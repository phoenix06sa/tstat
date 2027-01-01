// Team match list (pool + bracket, chronological) and work/ref assignments.
// Sources: /schedule/past (completed, always available) merged with
// /schedule/current (upcoming/in-progress), deduped by MatchId.

import { fmtTime, fmtDate } from '@/lib/aes';

// A match's opponent identity. Club events carry First/SecondTeamCode on the
// match; high school events omit those fields entirely and only give ids.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
function opponentIdentity(m: any, iFirst: boolean): string {
  const code = iFirst ? m.SecondTeamCode : m.FirstTeamCode;
  if (code) return String(code);
  const id = iFirst ? m.SecondTeamId : m.FirstTeamId;
  return id === null || id === undefined ? '' : String(id);
}

export interface SetScore {
  us: number | null;
  them: number | null;
}

export type MatchOutcome = 'win' | 'loss' | 'tie' | null;

export interface TeamMatch {
  matchName: string;
  time: string;
  date: string;
  court: string;
  opponent: string;
  opponentCode: string;
  workTeam: string;
  hasScores: boolean;
  sets: SetScore[];
  weWon: boolean | null;
  outcome: MatchOutcome;
  isPoolPlay: boolean;
  poolName?: string;
  unscheduled?: boolean;
  timestamp: number;
}

export interface WorkAssignment {
  play: string;
  time: string;
  date: string;
  court: string;
  timestamp: number;
}

// playDates maps a play's FullName to the YYYY-MM-DD it occurs on. Used as
// a date fallback for matches with no scheduled time (AES leaves a final
// that follows the semis unscheduled).
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function buildMatches(past: any, current: any, teamId: string, playDates: Record<string, string> = {}): TeamMatch[] {
  const matches: TeamMatch[] = [];
  const seenMatchIds = new Set<number>();

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const addMatch = (m: any, playType: number, iFirst: boolean, playName: string, completePlayName = '') => {
    const matchId = m.MatchId || m.matchId;
    if (seenMatchIds.has(matchId)) return;
    seenMatchIds.add(matchId);
    const opponent = iFirst ? m.SecondTeamName : m.FirstTeamName;
    const opponentCode = opponentIdentity(m, iFirst);
    const ourWon = Boolean(iFirst ? m.FirstTeamWon : m.SecondTeamWon);
    const oppWon = Boolean(iFirst ? m.SecondTeamWon : m.FirstTeamWon);
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const sets: SetScore[] = (m.Sets || []).map((s: any) => ({
      us: iFirst ? s.FirstTeamScore : s.SecondTeamScore,
      them: iFirst ? s.SecondTeamScore : s.FirstTeamScore,
    }));
    // AES returns TypeOfOutcome === 3 with FirstTeamWon === false and
    // SecondTeamWon === false for a 2-set split (1-1 tie). Never fall through
    // to weWon = false when neither team won the match.
    const playedSets = sets.filter(s => s.us !== null && s.them !== null);
    const setsUs = playedSets.filter(s => (s.us ?? 0) > (s.them ?? 0)).length;
    const setsThem = playedSets.filter(s => (s.them ?? 0) > (s.us ?? 0)).length;
    let outcome: MatchOutcome = null;
    if (m.HasScores) {
      if (ourWon && !oppWon) outcome = 'win';
      else if (oppWon && !ourWon) outcome = 'loss';
      else if (m.TypeOfOutcome === 3 || (playedSets.length > 0 && setsUs === setsThem)) outcome = 'tie';
    }
    const weWon = outcome === 'win' ? true : outcome === 'loss' ? false : null;
    const sched = m.ScheduledStartDateTime && !m.ScheduledStartDateTime.startsWith('0001-') ? m.ScheduledStartDateTime : '';
    const playDay = sched ? '' : (playDates[`${playType}:${playName}`] || playDates[playName] || '');
    const unscheduled = playType === 0 && !sched && !m.Court?.Name && !m.HasScores;
    matches.push({
      matchName: m.MatchFullName,
      time: fmtTime(sched),
      date: fmtDate(sched || playDay),
      court: m.Court?.Name,
      opponent,
      opponentCode,
      workTeam: m.WorkTeamText,
      hasScores: m.HasScores,
      sets,
      weWon,
      outcome,
      isPoolPlay: playType === 0,
      ...(playType === 0 && (completePlayName || playName) ? { poolName: completePlayName || playName } : {}),
      ...(unscheduled ? { unscheduled: true } : {}),
      // Unscheduled matches sort to the end of their play's day (a final
      // follows the semis), or to the very end if the day is unknown too
      timestamp: sched ? new Date(sched).getTime()
        : playDay ? new Date(`${playDay}T23:59:59`).getTime()
        : Number.MAX_SAFE_INTEGER,
    });
  };

  // Past matches (completed)
  if (past) {
    for (const block of past) {
      const m = block.Match;
      if (!m) continue;
      const playType = block.Play?.Type ?? block.PlayType ?? 0;
      const iFirst = m.FirstTeamId === Number(teamId);
      addMatch(m, playType, iFirst, block.Play?.FullName || '', block.Play?.CompleteFullName || '');
    }
  }

  // Current matches (upcoming/in-progress)
  if (current) {
    for (const block of current) {
      const playType = block.Play?.Type ?? 0;
      for (const m of (block.Matches || [])) {
        const iFirst = m.FirstTeamId === Number(teamId);
        addMatch(m, playType, iFirst, block.Play?.FullName || '', block.Play?.CompleteFullName || '');
      }
    }
  }

  matches.sort((a, b) => a.timestamp - b.timestamp);
  return matches;
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function buildWorkAssignments(work: any): WorkAssignment[] {
  const workAssignments: WorkAssignment[] = [];
  if (work) {
    for (const block of work) {
      const sched: string = block.Match?.ScheduledStartDateTime || '';
      const validSched = sched && !sched.startsWith('0001-') ? sched : '';
      workAssignments.push({
        play: block.Play?.FullName,
        time: fmtTime(validSched),
        date: fmtDate(validSched),
        court: block.Match?.Court?.Name,
        timestamp: validSched ? new Date(validSched).getTime() : Number.MAX_SAFE_INTEGER,
      });
    }
  }
  workAssignments.sort((a, b) => a.timestamp - b.timestamp);
  return workAssignments;
}
