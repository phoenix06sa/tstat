// Exact round-robin pool scenario math using every team's live record.
// Accounts for opponents who have already passed a win total or can no longer
// catch it, plus round-robin impossibility bounds (at most 1 unbeaten team and
// at most 1 winless team in a completed round-robin pool).

export interface ScenarioTeam {
  teamName: string;
  isUs: boolean;
  matchesWon: number;
  matchesLost: number;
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

export interface PoolScenarioSummary {
  poolName: string;
  teamName: string;
  opponents: string[];
  teamCount: number;
  matchesEach: number;
  currentWins: number;
  currentLosses: number;
  remaining: number;
  complete: boolean;
  finishText: string;
  bestReachable: number;
  worstReachable: number;
  statusBanner: string | null;
  rows: ScenarioRow[];
  bottomLine: string;
}

function ordinalPlace(p: number): string {
  if (p === 1) return '🥇 1st';
  if (p === 2) return '🥈 2nd';
  if (p === 3) return '🥉 3rd';
  return `${p}th`;
}

function shortOrdinal(p: number): string {
  const s = ['th', 'st', 'nd', 'rd'];
  const v = p % 100;
  return `${p}${s[(v - 20) % 10] || s[v] || s[0]}`;
}

export function computePoolScenarios(poolName: string, standings: ScenarioTeam[]): PoolScenarioSummary {
  const N = standings.length;
  const matchesEach = Math.max(1, N - 1);
  const us = standings.find(t => t.isUs);
  const others = standings.filter(t => !t.isUs);
  const cw = us?.matchesWon ?? 0;
  const cl = us?.matchesLost ?? 0;
  const remaining = Math.max(0, matchesEach - (cw + cl));
  const complete = remaining === 0 || (us?.finishRank != null);

  const oppBounds = others.map(t => {
    const w = t.matchesWon ?? 0;
    const l = t.matchesLost ?? 0;
    const rem = Math.max(0, matchesEach - (w + l));
    return { name: t.teamName, w, l, rem, maxW: w + rem };
  });

  const rows: ScenarioRow[] = [];
  for (let fw = cw + remaining; fw >= cw; fw--) {
    const fl = matchesEach - fw;
    const winsNeeded = fw - cw;
    const lossesInRem = remaining - winsNeeded;

    // Opponents already strictly ahead of fw (we cannot pass them)
    const certainAbove = oppBounds.filter(o => o.w > fw).length;
    // Opponents who cannot even tie fw even if they win out
    const certainBelow = oppBounds.filter(o => o.maxW < fw).length;
    // Opponents who could finish tied at fw or pass fw
    const couldFinishAtOrAbove = oppBounds.filter(o => o.maxW >= fw).length;
    const couldTie = oppBounds.filter(o => o.w <= fw && o.maxW >= fw).length;

    let bestPlace = 1 + certainAbove;
    let worstPlace = Math.min(N, 1 + couldFinishAtOrAbove);

    // Round-robin exact identities:
    // 1. Going undefeated (fw === matchesEach) means we beat every opponent,
    //    so no opponent can reach matchesEach wins → guaranteed 1st.
    if (fw === matchesEach) {
      bestPlace = 1;
      worstPlace = 1;
    }
    // 2. Going winless (fw === 0) means every opponent beats us (w >= 1),
    //    so no opponent can finish at 0 wins → guaranteed last (Nth).
    if (fw === 0 && N > 1) {
      bestPlace = N;
      worstPlace = N;
    }
    // 3. Total wins across a completed round-robin pool is fixed at N*(N-1)/2.
    //    If we finish with fw wins, the other N-1 teams split the remaining
    //    totalWinsOther = N*(N-1)/2 - fw wins, which caps how many opponents
    //    can finish >= fw (or strictly > fw).
    const totalPoolWins = (N * (N - 1)) / 2;
    const otherWinsPool = totalPoolWins - fw;
    const minOppWinsSum = oppBounds.reduce((s, o) => s + o.w, 0);
    const extraOppWinsAvail = Math.max(0, otherWinsPool - minOppWinsSum);
    // Max number of opponents who could reach >= fw given remaining win budget
    const sortedDeficits = oppBounds
      .map(o => (o.maxW < fw ? Infinity : Math.max(0, fw - o.w)))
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

    // If we lose lossesInRem remaining matches, at least 1 opponent we still
    // play gets a win, which already fits within the total-wins budget.
    if (lossesInRem === 0 && certainAbove === 0 && fw === matchesEach) {
      worstPlace = 1;
    }
    worstPlace = Math.max(bestPlace, Math.min(N, worstPlace));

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
      note = `Locks in ${shortOrdinal(bestPlace)} outright based on current pool records.`;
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

  const bestReachable = rows.length ? Math.min(...rows.map(r => r.bestPlace)) : 1;
  const worstReachable = rows.length ? Math.max(...rows.map(r => r.worstPlace)) : N;

  let statusBanner: string | null = null;
  if (!complete && (cw + cl > 0 || oppBounds.some(o => o.w + o.l > 0))) {
    if (bestReachable === worstReachable) {
      statusBanner = `Locked into ${shortOrdinal(bestReachable)} place regardless of remaining matches.`;
    } else if (bestReachable > 1) {
      statusBanner = `1st place is already out of reach — best possible finish is ${shortOrdinal(bestReachable)}.`;
    } else if (worstReachable < N) {
      statusBanner = `Clinched at least ${shortOrdinal(worstReachable)} place (cannot finish ${shortOrdinal(N)}).`;
    }
  }

  const topRow = rows[0];
  const botRow = rows[rows.length - 1];
  const bottomLine = topRow && botRow
    ? `Win out → ${topRow.placeLabel}; lose out → ${botRow.placeLabel}.`
    : '';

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
    finishText: us?.finishRankText || '',
    bestReachable,
    worstReachable,
    statusBanner,
    rows,
    bottomLine,
  };
}
