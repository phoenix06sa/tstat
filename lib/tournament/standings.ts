// Pool standings with tiebreaker explanations.
// AES breaks pool ties by: match win % → set win % → point ratio.

import { teamKey, displayCode, sameTeam } from '@/lib/aes';

export interface PoolStanding {
  teamName: string;
  /** Identity — TeamCode, or TeamId for events (high school) that have no codes. */
  teamCode: string;
  /** Code to print; empty when the event doesn't use team codes. */
  displayCode: string;
  isUs: boolean;
  matchesWon: number;
  matchesLost: number;
  setsWon: number;
  setsLost: number;
  matchPct: string;
  setPercent: number | null;
  pointRatio: number | null;
  finishRank: number | null;
  overallRank: number | null;
  finishRankText: string;
  tiebreaker: string | null;
}

// AES sends the literal string "NaN" for SetPercent/PointRatio before a team
// has played any matches. Coerce finite numbers only so comparisons and display
// formatting never treat "NaN" as a valid numeric stat.
function toFiniteNumber(v: unknown): number | null {
  if (typeof v === 'number') return Number.isFinite(v) ? v : null;
  if (typeof v === 'string' && v.trim() !== '') {
    const n = Number(v);
    return Number.isFinite(n) ? n : null;
  }
  return null;
}

// Rank two pool teams. Use the official FinishRank once it's posted; until then
// (live pool play) FinishRank is null, so fall back to AES's tiebreaker order:
// match win % → set win % → point ratio. Without this, live standings/projections
// fall back to the raw AES slot order — a 3-0 team can show below a 1-2 team.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function comparePoolTeams(a: any, b: any): number {
  const fa = a.FinishRank ?? null;
  const fb = b.FinishRank ?? null;
  if (fa !== null && fb !== null && fa !== fb) return fa - fb;
  if (fa !== null && fb === null) return -1;
  if (fa === null && fb !== null) return 1;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const winPct = (t: any) => {
    const tot = (t.MatchesWon || 0) + (t.MatchesLost || 0);
    return tot ? t.MatchesWon / tot : 0;
  };
  if (winPct(a) !== winPct(b)) return winPct(b) - winPct(a);
  const sa = toFiniteNumber(a.SetPercent) ?? 0, sb = toFiniteNumber(b.SetPercent) ?? 0;
  if (sa !== sb) return sb - sa;
  const pa = toFiniteNumber(a.PointRatio) ?? 0, pb = toFiniteNumber(b.PointRatio) ?? 0;
  if (pa !== pb) return pb - pa;
  return 0;
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function buildPoolStandings(rawTeams: any[], teamCode: string): PoolStanding[] {
  const matchRecordGroups: Record<string, typeof rawTeams> = {};
  for (const t of rawTeams) {
    const key = `${t.MatchesWon}-${t.MatchesLost}`;
    if (!matchRecordGroups[key]) matchRecordGroups[key] = [];
    matchRecordGroups[key].push(t);
  }
  const tiebreakers: Record<string, string> = {};
  for (const [record, group] of Object.entries(matchRecordGroups)) {
    const playedGroup = group.filter(
      (t: { MatchesWon?: number; MatchesLost?: number; SetsWon?: number; SetsLost?: number }) =>
        (t.MatchesWon || 0) + (t.MatchesLost || 0) + (t.SetsWon || 0) + (t.SetsLost || 0) > 0,
    );
    if (playedGroup.length < 2) continue;
    const setPercs = playedGroup.map((t: { SetPercent: unknown }) => toFiniteNumber(t.SetPercent));
    const allSameSetPerc = setPercs.every((v: number | null) => v === setPercs[0]);
    for (const t of playedGroup) {
      const k = teamKey(t);
      if (!k) continue;
      const sp = toFiniteNumber(t.SetPercent);
      const pr = toFiniteNumber(t.PointRatio);
      if (!allSameSetPerc) {
        tiebreakers[k] = `Tied ${record} on matches, ranked by set % (${sp !== null ? (sp * 100).toFixed(1) : 'N/A'}%)`;
      } else {
        tiebreakers[k] = `Tied ${record} on matches + sets, ranked by point ratio (${pr !== null ? pr.toFixed(3) : 'N/A'})`;
      }
    }
  }

  return [...rawTeams].sort(comparePoolTeams).map((t) => {
    const k = teamKey(t);
    return {
      teamName: t.TeamName || t.TeamText || 'TBD',
      teamCode: k,
      displayCode: displayCode(t),
      isUs: sameTeam(k, teamCode),
      matchesWon: t.MatchesWon,
      matchesLost: t.MatchesLost,
      setsWon: t.SetsWon,
      setsLost: t.SetsLost,
      matchPct: t.MatchPercent,
      setPercent: toFiniteNumber(t.SetPercent),
      pointRatio: toFiniteNumber(t.PointRatio),
      finishRank: t.FinishRank,
      overallRank: t.OverallRank,
      finishRankText: t.FinishRankText,
      tiebreaker: (k && tiebreakers[k]) || null,
    };
  });
}
