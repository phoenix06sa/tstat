// Exact round-robin pool scenario math using every team's live record,
// set win %, and point ratio.
//
// Handles:
// - Pre-pool & mid-pool bounds (exact round-robin win budget + finished-opponent tiebreakers)
// - "Waiting on other pool matches" (when our team is done but the pool isn't)
// - Live single-match simulation (2-0, 2-1, 1-2, 0-2) with Set % & Point Ratio bounds
//   so the UI can cross out impossible finishes, hide eliminated brackets from
//   "you could land here", and show a plain-English rooting guide.

export interface ScenarioTeam {
  teamName: string;
  isUs: boolean;
  matchesWon: number;
  matchesLost: number;
  setsWon?: number;
  setsLost?: number;
  setPercent?: number | null;
  pointRatio?: number | null;
  finishRank?: number | null;
  finishRankText?: string;
}

export interface ScenarioRow {
  wins: number;
  losses: number;
  bestPlace: number;
  worstPlace: number;
  placeLabel: string;
  condition: string;
  note: string;
  clinched: boolean;
}

export interface RootingOutcome {
  label: string;
  detail: string;
  bestPlace: number;
  worstPlace: number;
  likelyPlace: number;
  placeLabel: string;
  favorable: boolean;
}

export interface RootingGuide {
  matchLabel: string;
  headline: string;
  outcomes: RootingOutcome[];
}

export interface PoolScenarioSummary {
  poolName: string;
  teamName: string;
  opponents: string[];
  teamCount: number;
  matchesEach: number;
  currentWins: number;
  currentLosses: number;
  remaining: number;
  /** True only when the entire pool is settled (official finishRank posted or all pool matches done). */
  complete: boolean;
  /** True when our team has played all its matches (even if other teams in the pool are still playing). */
  ourMatchesDone: boolean;
  /** True when our matches are finished, but other pool matches still decide our seed. */
  waitingOnOthers: boolean;
  finishText: string;
  bestReachable: number;
  worstReachable: number;
  /** Exact sorted list of pool finish ranks (1..N) still realistically reachable. */
  reachableRanks: number[];
  /** Ranks better than bestReachable that are already mathematically eliminated. */
  eliminatedAbove: number[];
  /** Ranks worse than worstReachable that we have already clinched above. */
  clinchedAbove: number[];
  statusBanner: string | null;
  rootingGuide: RootingGuide | null;
  rows: ScenarioRow[];
  bottomLine: string;
}

function ordinalPlace(p: number): string {
  if (p === 1) return '🥇 1st';
  if (p === 2) return '🥈 2nd';
  if (p === 3) return '🥉 3rd';
  return `${p}th`;
}

export function shortOrdinal(p: number): string {
  const s = ['th', 'st', 'nd', 'rd'];
  const v = p % 100;
  return `${p}${s[(v - 20) % 10] || s[v] || s[0]}`;
}

function finiteOrNull(v: unknown): number | null {
  return typeof v === 'number' && Number.isFinite(v) ? v : null;
}

function calcSetPct(t: ScenarioTeam, extraSW = 0, extraSL = 0): number | null {
  if (typeof t.setsWon === 'number' && typeof t.setsLost === 'number') {
    const sw = t.setsWon + extraSW;
    const sl = t.setsLost + extraSL;
    const tot = sw + sl;
    return tot > 0 ? sw / tot : null;
  }
  if (extraSW === 0 && extraSL === 0) return finiteOrNull(t.setPercent);
  return null;
}

// Compare two finished teams using AES order: match wins -> set % -> point ratio.
// Returns > 0 if `a` is strictly ahead of `b`, < 0 if strictly behind, 0 if unknown/exact tie.
function compareFinishedTiebreak(a: ScenarioTeam, b: ScenarioTeam): number {
  const sa = calcSetPct(a);
  const sb = calcSetPct(b);
  if (sa !== null && sb !== null && Math.abs(sa - sb) > 1e-9) {
    return sa > sb ? 1 : -1;
  }
  const pa = finiteOrNull(a.pointRatio);
  const pb = finiteOrNull(b.pointRatio);
  if (pa !== null && pb !== null && Math.abs(pa - pb) > 1e-6) {
    return pa > pb ? 1 : -1;
  }
  return 0;
}

// Estimate realistic post-match point ratio bounds for a team that just played
// a 2-0, 2-1, 1-2, or 0-2 final match.
function postMatchPointRatioBounds(
  preRatio: number | null,
  preSetsPlayed: number,
  result: '2-0' | '2-1' | '1-2' | '0-2',
): { min: number; typ: number; max: number } | null {
  if (preRatio === null || preRatio <= 0) return null;
  const estAgainst = Math.max(20, preSetsPlayed * 20);
  const estFor = preRatio * estAgainst;

  // Normal volleyball set score envelopes (best-of-3 to 25, deciding set to 15):
  //   2-0: narrow 25-23/25-23 (+50/+46), typical 25-18/25-18 (+50/+36), blowout 25-10/25-10 (+50/+20)
  //   0-2: close  23-25/23-25 (+46/+50), typical 18-25/18-25 (+36/+50), blowout 10-25/10-25 (+20/+50)
  //   2-1: narrow 25-23/18-25/15-13 (+58/+61), typical 25-20/20-25/15-12 (+60/+57), decisive 25-15/23-25/15-8 (+63/+48)
  //   1-2: close  23-25/25-18/13-15 (+61/+58), typical 20-25/25-20/12-15 (+57/+60), decisive 15-25/25-23/8-15 (+48/+63)
  if (result === '2-0') {
    return {
      min: (estFor + 50) / (estAgainst + 46),
      typ: (estFor + 50) / (estAgainst + 36),
      max: (estFor + 50) / (estAgainst + 20),
    };
  }
  if (result === '0-2') {
    return {
      min: (estFor + 20) / (estAgainst + 50),
      typ: (estFor + 36) / (estAgainst + 50),
      max: (estFor + 46) / (estAgainst + 50),
    };
  }
  if (result === '2-1') {
    return {
      min: (estFor + 55) / (estAgainst + 62),
      typ: (estFor + 60) / (estAgainst + 56),
      max: (estFor + 65) / (estAgainst + 46),
    };
  }
  return {
    min: (estFor + 46) / (estAgainst + 65),
    typ: (estFor + 56) / (estAgainst + 60),
    max: (estFor + 62) / (estAgainst + 55),
  };
}

interface SimResult {
  key: 'A20' | 'A21' | 'B21' | 'B20';
  winner: 'A' | 'B';
  score: '2-0' | '2-1';
  bestPlace: number;
  worstPlace: number;
  likelyPlace: number;
  reason: string;
  blowoutCaveat: boolean;
}

function simulateSingleRemainingMatch(
  standings: ScenarioTeam[],
  us: ScenarioTeam,
  teamA: ScenarioTeam,
  teamB: ScenarioTeam,
): { outcomes: SimResult[]; bestReachable: number; worstReachable: number; guide: RootingGuide } {
  const usW = us.matchesWon;
  const usSetPct = calcSetPct(us);
  const usPtRatio = finiteOrNull(us.pointRatio);

  const evalOne = (
    key: SimResult['key'],
    winner: 'A' | 'B',
    score: '2-0' | '2-1',
  ): SimResult => {
    const aWon = winner === 'A';
    const winSW = 2;
    const winSL = score === '2-0' ? 0 : 1;
    const loseSW = score === '2-0' ? 0 : 1;
    const loseSL = 2;

    const aResult: '2-0' | '2-1' | '1-2' | '0-2' = aWon ? score : (score === '2-0' ? '0-2' : '1-2');
    const bResult: '2-0' | '2-1' | '1-2' | '0-2' = !aWon ? score : (score === '2-0' ? '0-2' : '1-2');

    let minAbove = 0;
    let maxAbove = 0;
    let typAbove = 0;
    let decidedBySet = false;
    let decidedByRatio = false;
    let blowoutCaveat = false;

    for (const o of standings) {
      if (o.isUs) continue;
      const isA = o === teamA;
      const isB = o === teamB;
      const addW = isA ? (aWon ? 1 : 0) : isB ? (!aWon ? 1 : 0) : 0;
      const addSW = isA ? (aWon ? winSW : loseSW) : isB ? (!aWon ? winSW : loseSW) : 0;
      const addSL = isA ? (aWon ? winSL : loseSL) : isB ? (!aWon ? winSL : loseSL) : 0;

      const ow = o.matchesWon + addW;
      if (ow > usW) {
        minAbove++; maxAbove++; typAbove++;
        continue;
      }
      if (ow < usW) continue;

      // Tied on match wins -> check Set %
      const oSetPct = calcSetPct(o, addSW, addSL);
      if (oSetPct !== null && usSetPct !== null && Math.abs(oSetPct - usSetPct) > 1e-9) {
        decidedBySet = true;
        if (oSetPct > usSetPct) {
          minAbove++; maxAbove++; typAbove++;
        }
        continue;
      }

      // Tied on both match wins AND Set % -> check Point Ratio
      decidedByRatio = true;
      if (!isA && !isB) {
        const cmp = compareFinishedTiebreak(o, us);
        if (cmp > 0) { minAbove++; maxAbove++; typAbove++; }
        else if (cmp === 0) { maxAbove++; }
        continue;
      }

      const preSets = (typeof o.setsWon === 'number' && typeof o.setsLost === 'number')
        ? (o.setsWon + o.setsLost)
        : (o.matchesWon + o.matchesLost) * 2;
      const bounds = postMatchPointRatioBounds(finiteOrNull(o.pointRatio), preSets, isA ? aResult : bResult);
      if (!bounds || usPtRatio === null) {
        maxAbove++;
        typAbove++;
        continue;
      }

      const eps = 0.015;
      if (bounds.min > usPtRatio + eps) {
        minAbove++; maxAbove++; typAbove++;
      } else if (bounds.max < usPtRatio - eps) {
        // Strictly below us
      } else {
        maxAbove++;
        if (bounds.typ >= usPtRatio) {
          typAbove++;
          if (bounds.typ > usPtRatio + 0.03) blowoutCaveat = true;
        }
      }
    }

    const bestPlace = 1 + minAbove;
    const worstPlace = 1 + maxAbove;
    const likelyPlace = 1 + typAbove;

    let reason = 'Outright on match record';
    if (decidedByRatio) {
      reason = blowoutCaveat
        ? 'Tied on match record & set % — likely decided on point ratio (needs a big blowout to flip)'
        : 'Tied on match record & set % — decided by point ratio';
    } else if (decidedBySet) {
      reason = 'Tied on match record — decided cleanly by set %';
    }

    return { key, winner, score, bestPlace, worstPlace, likelyPlace, reason, blowoutCaveat };
  };

  const outcomes: SimResult[] = [
    evalOne('A20', 'A', '2-0'),
    evalOne('A21', 'A', '2-1'),
    evalOne('B21', 'B', '2-1'),
    evalOne('B20', 'B', '2-0'),
  ];

  const bestReachable = Math.min(...outcomes.map(o => o.bestPlace));
  const worstReachable = Math.max(...outcomes.map(o => o.worstPlace));

  const fmtOutcomePlace = (o: SimResult): string => {
    if (o.bestPlace === o.worstPlace) return ordinalPlace(o.bestPlace);
    if (o.blowoutCaveat && o.likelyPlace > o.bestPlace) {
      return `${ordinalPlace(o.likelyPlace)} (likely)`;
    }
    return `${ordinalPlace(o.bestPlace)} – ${shortOrdinal(o.worstPlace)}`;
  };

  const [a20, a21, b21, b20] = outcomes;
  const sameExact = (x: SimResult, y: SimResult) =>
    x.bestPlace === y.bestPlace && x.worstPlace === y.worstPlace && x.likelyPlace === y.likelyPlace;

  const grouped: RootingOutcome[] = [];
  let headline = '';

  const allSame = sameExact(a20, a21) && sameExact(a21, b21) && sameExact(b21, b20);
  if (allSame) {
    headline = a20.bestPlace === a20.worstPlace
      ? `Locked into ${shortOrdinal(a20.bestPlace)} regardless of the final match`
      : `Finish stays ${shortOrdinal(a20.bestPlace)}–${shortOrdinal(a20.worstPlace)} regardless of who wins`;
    grouped.push({
      label: 'Any result',
      detail: a20.reason,
      bestPlace: a20.bestPlace,
      worstPlace: a20.worstPlace,
      likelyPlace: a20.likelyPlace,
      placeLabel: fmtOutcomePlace(a20),
      favorable: true,
    });
  } else if (sameExact(a20, a21) && sameExact(a21, b21) && !sameExact(a20, b20)) {
    // A wins (2-0 or 2-1) OR A takes 1 set (B wins 2-1) -> all give the same rank!
    const aBetter = a20.likelyPlace <= b20.likelyPlace;
    headline = aBetter
      ? `Root for ${teamA.teamName} to win — or even take 1 set`
      : `Root for ${teamB.teamName} to win 2–0`;
    grouped.push({
      label: `${teamA.teamName} wins — or even takes 1 set`,
      detail: a20.bestPlace === a20.worstPlace
        ? `Locks in ${shortOrdinal(a20.bestPlace)} (outright if ${teamA.teamName} wins, or on set % if ${teamB.teamName} wins 2–1)`
        : a20.reason,
      bestPlace: a20.bestPlace,
      worstPlace: a20.worstPlace,
      likelyPlace: a20.likelyPlace,
      placeLabel: fmtOutcomePlace(a20),
      favorable: aBetter,
    });
    grouped.push({
      label: `${teamB.teamName} wins 2–0`,
      detail: b20.reason,
      bestPlace: b20.bestPlace,
      worstPlace: b20.worstPlace,
      likelyPlace: b20.likelyPlace,
      placeLabel: fmtOutcomePlace(b20),
      favorable: !aBetter,
    });
  } else if (sameExact(b20, b21) && sameExact(b21, a21) && !sameExact(b20, a20)) {
    // Mirror: B wins (2-0 or 2-1) OR B takes 1 set (A wins 2-1) -> same rank!
    const bBetter = b20.likelyPlace <= a20.likelyPlace;
    headline = bBetter
      ? `Root for ${teamB.teamName} to win — or even take 1 set`
      : `Root for ${teamA.teamName} to win 2–0`;
    grouped.push({
      label: `${teamB.teamName} wins — or even takes 1 set`,
      detail: b20.bestPlace === b20.worstPlace
        ? `Locks in ${shortOrdinal(b20.bestPlace)} (outright if ${teamB.teamName} wins, or on set % if ${teamA.teamName} wins 2–1)`
        : b20.reason,
      bestPlace: b20.bestPlace,
      worstPlace: b20.worstPlace,
      likelyPlace: b20.likelyPlace,
      placeLabel: fmtOutcomePlace(b20),
      favorable: bBetter,
    });
    grouped.push({
      label: `${teamA.teamName} wins 2–0`,
      detail: a20.reason,
      bestPlace: a20.bestPlace,
      worstPlace: a20.worstPlace,
      likelyPlace: a20.likelyPlace,
      placeLabel: fmtOutcomePlace(a20),
      favorable: !bBetter,
    });
  } else if (sameExact(a20, a21) && sameExact(b20, b21)) {
    // Clean winner split: A wins vs B wins
    const aBetter = a20.likelyPlace <= b20.likelyPlace;
    headline = aBetter
      ? `Root for ${teamA.teamName} to win`
      : `Root for ${teamB.teamName} to win`;
    grouped.push({
      label: `${teamA.teamName} wins`,
      detail: a20.reason,
      bestPlace: a20.bestPlace,
      worstPlace: a20.worstPlace,
      likelyPlace: a20.likelyPlace,
      placeLabel: fmtOutcomePlace(a20),
      favorable: aBetter,
    });
    grouped.push({
      label: `${teamB.teamName} wins`,
      detail: b20.reason,
      bestPlace: b20.bestPlace,
      worstPlace: b20.worstPlace,
      likelyPlace: b20.likelyPlace,
      placeLabel: fmtOutcomePlace(b20),
      favorable: !aBetter,
    });
  } else {
    // Distinct set-score sensitivity — show all 4 outcomes cleanly
    const bestLikely = Math.min(...outcomes.map(o => o.likelyPlace));
    const bestOne = outcomes.find(o => o.likelyPlace === bestLikely)!;
    headline = `Root for ${bestOne.winner === 'A' ? teamA.teamName : teamB.teamName} to win ${bestOne.score}`;
    for (const o of outcomes) {
      const wName = o.winner === 'A' ? teamA.teamName : teamB.teamName;
      grouped.push({
        label: `${wName} wins ${o.score}`,
        detail: o.reason,
        bestPlace: o.bestPlace,
        worstPlace: o.worstPlace,
        likelyPlace: o.likelyPlace,
        placeLabel: fmtOutcomePlace(o),
        favorable: o.likelyPlace === bestLikely,
      });
    }
  }

  return {
    outcomes,
    bestReachable,
    worstReachable,
    guide: {
      matchLabel: `${teamA.teamName} vs. ${teamB.teamName}`,
      headline,
      outcomes: grouped,
    },
  };
}

export function computePoolScenarios(poolName: string, standings: ScenarioTeam[]): PoolScenarioSummary {
  const N = standings.length;
  const matchesEach = Math.max(1, N - 1);
  const us = standings.find(t => t.isUs);
  const others = standings.filter(t => !t.isUs);
  const cw = us?.matchesWon ?? 0;
  const cl = us?.matchesLost ?? 0;
  const remaining = Math.max(0, matchesEach - (cw + cl));
  const ourMatchesDone = remaining === 0;

  const oppBounds = others.map(t => {
    const w = t.matchesWon ?? 0;
    const l = t.matchesLost ?? 0;
    const rem = Math.max(0, matchesEach - (w + l));
    return { team: t, name: t.teamName, w, l, rem, maxW: w + rem };
  });

  const allTeamsDone = N > 0 && standings.every(t => (t.matchesWon + t.matchesLost) >= matchesEach);
  const officialRankPosted = us?.finishRank != null;
  const complete = officialRankPosted || allTeamsDone;
  const waitingOnOthers = ourMatchesDone && !complete;

  // Check if we're waiting on a single remaining match between two other teams
  const unfinishedTeams = standings.filter(t => (t.matchesWon + t.matchesLost) < matchesEach);
  const totalPoolMatches = (N * (N - 1)) / 2;
  const totalPlayedMatches = standings.reduce((s, t) => s + t.matchesWon + t.matchesLost, 0) / 2;
  const poolMatchesLeft = Math.max(0, Math.round(totalPoolMatches - totalPlayedMatches));

  let rootingGuide: RootingGuide | null = null;
  let simBest: number | null = null;
  let simWorst: number | null = null;

  if (waitingOnOthers && us && poolMatchesLeft === 1 && unfinishedTeams.length === 2) {
    const [t1, t2] = [...unfinishedTeams].sort((a, b) =>
      (b.matchesWon - a.matchesWon) || ((calcSetPct(b) ?? 0) - (calcSetPct(a) ?? 0)),
    );
    const sim = simulateSingleRemainingMatch(standings, us, t1, t2);
    rootingGuide = sim.guide;
    simBest = sim.bestReachable;
    simWorst = sim.worstReachable;
  }

  const rows: ScenarioRow[] = [];
  for (let fw = cw + remaining; fw >= cw; fw--) {
    const fl = matchesEach - fw;
    const winsNeeded = fw - cw;
    const lossesInRem = remaining - winsNeeded;

    // Opponents already strictly ahead of fw (we cannot pass them)
    let certainAbove = oppBounds.filter(o => o.w > fw).length;
    // Opponents who cannot even tie fw even if they win out
    let certainBelow = oppBounds.filter(o => o.maxW < fw).length;
    // Opponents who could finish tied at fw or pass fw
    let couldFinishAtOrAbove = oppBounds.filter(o => o.maxW >= fw).length;

    // When our matches are done, compare exact Set % & Point Ratio against
    // any opponent who is ALSO done and tied with us at fw!
    if (ourMatchesDone && us) {
      for (const o of oppBounds) {
        if (o.rem === 0 && o.w === fw) {
          const cmp = compareFinishedTiebreak(o.team, us);
          if (cmp > 0) {
            certainAbove++;
          } else if (cmp < 0) {
            certainBelow++;
            couldFinishAtOrAbove--;
          }
        }
      }
    }

    const couldTie = oppBounds.filter(o => o.w <= fw && o.maxW >= fw && !(ourMatchesDone && o.rem === 0 && o.w === fw && compareFinishedTiebreak(o.team, us!) !== 0)).length;

    let bestPlace = 1 + certainAbove;
    let worstPlace = Math.min(N, 1 + couldFinishAtOrAbove);

    // Round-robin exact identities:
    if (fw === matchesEach) {
      bestPlace = 1;
      worstPlace = 1;
    }
    if (fw === 0 && N > 1) {
      bestPlace = N;
      worstPlace = N;
    }

    // Total wins across a completed round-robin pool is fixed at N*(N-1)/2.
    const totalPoolWins = (N * (N - 1)) / 2;
    const otherWinsPool = totalPoolWins - fw;
    const minOppWinsSum = oppBounds.reduce((s, o) => s + o.w, 0);
    const extraOppWinsAvail = Math.max(0, otherWinsPool - minOppWinsSum);
    const sortedDeficits = oppBounds
      .map(o => {
        if (o.maxW < fw) return Infinity;
        if (ourMatchesDone && us && o.rem === 0 && o.w === fw && compareFinishedTiebreak(o.team, us) < 0) {
          return Infinity;
        }
        return Math.max(0, fw - o.w);
      })
      .sort((a, b) => a - b);
    let budget = extraOppWinsAvail;
    let maxAtOrAbove = 0;
    for (const def of sortedDeficits) {
      if (!Number.isFinite(def)) continue;
      if (def <= budget) {
        budget -= def;
        maxAtOrAbove++;
      }
    }
    worstPlace = Math.min(worstPlace, 1 + maxAtOrAbove);

    if (lossesInRem === 0 && certainAbove === 0 && fw === matchesEach) {
      worstPlace = 1;
    }
    worstPlace = Math.max(bestPlace, Math.min(N, worstPlace));

    // If we ran exact single-match simulation (with Set % + Point Ratio), tighten bounds!
    if (simBest !== null && simWorst !== null && remaining === 0) {
      bestPlace = Math.max(bestPlace, simBest);
      worstPlace = Math.min(worstPlace, simWorst);
      if (worstPlace < bestPlace) worstPlace = bestPlace;
    }

    const record = `${fw}-${fl}`;
    let condition: string;
    if (remaining === 0) {
      condition = `Finished ${record}`;
    } else if (fw === cw + remaining) {
      condition = remaining === matchesEach ? `Win all ${matchesEach} (${record})` : `Win remaining ${remaining} (${record})`;
    } else if (fw === cw) {
      condition = remaining === matchesEach ? `Lose all ${matchesEach} (${record})` : `Lose remaining ${remaining} (${record})`;
    } else {
      condition = `Go ${record} (win ${winsNeeded} of ${remaining} left)`;
    }

    const clinched = bestPlace === worstPlace;
    const placeLabel = clinched
      ? ordinalPlace(bestPlace)
      : `${ordinalPlace(bestPlace)} – ${shortOrdinal(worstPlace)}`;

    let note: string;
    if (clinched) {
      note = `Locks in ${shortOrdinal(bestPlace)} outright based on current pool results.`;
    } else if (waitingOnOthers && rootingGuide) {
      note = rootingGuide.headline + '.';
    } else if (bestPlace === 1) {
      note = couldTie > 0
        ? 'Could finish 1st outright or tie on match record — sweeping sets protects tiebreakers.'
        : 'Depends on other pool results.';
    } else if (certainAbove > 0 && bestPlace > 1) {
      note = `${certainAbove} team${certainAbove === 1 ? ' already has' : 's already have'} more wins than ${fw}; ties among remaining teams go to set % then point ratio.`;
    } else if (worstPlace === N) {
      note = certainBelow > 0
        ? 'Ties go to set %, then point ratio.'
        : 'Avoid last by beating another team at this record on set % or point ratio.';
    } else {
      note = 'Ties at this record are broken by set win %, then point ratio.';
    }

    rows.push({
      wins: fw,
      losses: fl,
      bestPlace,
      worstPlace,
      placeLabel,
      condition,
      note,
      clinched,
    });
  }

  let bestReachable = rows.length ? Math.min(...rows.map(r => r.bestPlace)) : 1;
  let worstReachable = rows.length ? Math.max(...rows.map(r => r.worstPlace)) : N;

  if (complete && us?.finishRank != null) {
    bestReachable = us.finishRank;
    worstReachable = us.finishRank;
  }

  const reachableRanks: number[] = [];
  for (let r = bestReachable; r <= worstReachable; r++) reachableRanks.push(r);
  const eliminatedAbove: number[] = [];
  for (let r = 1; r < bestReachable; r++) eliminatedAbove.push(r);
  const clinchedAbove: number[] = [];
  for (let r = worstReachable + 1; r <= N; r++) clinchedAbove.push(r);

  const anyPlayed = (cw + cl > 0) || oppBounds.some(o => o.w + o.l > 0);
  let statusBanner: string | null = null;
  if (!complete && anyPlayed) {
    if (bestReachable === worstReachable) {
      statusBanner = `Locked into ${shortOrdinal(bestReachable)} place regardless of remaining matches.`;
    } else if (bestReachable > 1 && worstReachable < N) {
      statusBanner = `Fighting for ${shortOrdinal(bestReachable)}–${shortOrdinal(worstReachable)} (${shortOrdinal(1)} place is already out of reach, and you cannot finish ${shortOrdinal(N)}).`;
    } else if (bestReachable > 1) {
      statusBanner = `1st place is already out of reach — best possible finish is ${shortOrdinal(bestReachable)}.`;
    } else if (worstReachable < N) {
      statusBanner = `Clinched at least ${shortOrdinal(worstReachable)} place (cannot finish ${shortOrdinal(N)}).`;
    }
  }

  const topRow = rows[0];
  const botRow = rows[rows.length - 1];
  const bottomLine = waitingOnOthers && rootingGuide
    ? rootingGuide.headline + '.'
    : (topRow && botRow
      ? `Win out → ${topRow.placeLabel}; lose out → ${botRow.placeLabel}.`
      : '');

  return {
    poolName,
    teamName: us?.teamName ?? 'Your team',
    opponents: others.map(t => t.teamName),
    teamCount: N,
    matchesEach,
    currentWins: cw,
    currentLosses: cl,
    remaining,
    complete,
    ourMatchesDone,
    waitingOnOthers,
    finishText: us?.finishRankText || '',
    bestReachable,
    worstReachable,
    reachableRanks,
    eliminatedAbove,
    clinchedAbove,
    statusBanner,
    rootingGuide,
    rows,
    bottomLine,
  };
}
