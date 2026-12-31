// Active bracket view: the round-by-round championship-path display for a
// bracket. Built for the bracket our team is in (highlighted) and — once a
// bracket has its teams slotted — for every other bracket too, so Silver,
// flights, etc. render the same scored view as Gold.
//
// AES populates team slots one round ahead; later rounds say "Winner of
// Match N" with null FirstTeam. The iterative resolution loop below keeps
// substituting winners until no more changes, so all rounds fill in as the
// day progresses.

import { fmtDate, fmtTime, teamKey, sameTeam, extractBracketTeams, extractAllSources } from '@/lib/aes';
import { buildPoolStandings } from './standings';
import type { DayPlays, FinishRangeMap } from './types';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type AnyMatch = any;

export interface ActiveBracketInput {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  current: any;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  past: any;
  allDaysPlays: DayPlays[];
  teamCode: string;
  bracketFinishRanges: FinishRangeMap;
}

// Build the round-by-round scored view for a single bracket play node.
// `populated` is true once real teams are slotted (or any match has scores),
// which is the signal the UI uses to switch a bracket from the simple
// who-plays-who tree to this full scored view.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
function buildBracketViewFromPlay(bracketPlay: any, teamCode: string, bracketFinishRanges: FinishRangeMap): object | null {
  if (!bracketPlay) return null;

  // Collect all matches from the bracket tree
  const allMatches: Record<number, AnyMatch> = {};
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const collectMatches = (node: any, depth: number) => {
    if (!node) return;
    const m = node.Match || {};
    const mid = m.MatchId;
    if (!mid || allMatches[mid]) return;
    const t1 = m.FirstTeam;
    const t2 = m.SecondTeam;
    const t1name = t1?.Name || m.FirstTeamText || 'TBD';
    const t2name = t2?.Name || m.SecondTeamText || 'TBD';
    // Identity, with an id fallback for events that have no team codes.
    // sameTeam() refuses to match two empty identities — otherwise every
    // unslotted "Winner of…" placeholder would read as our team.
    const t1code = teamKey(t1);
    const t2code = teamKey(t2);
    const isUs1 = sameTeam(t1code, teamCode);
    const isUs2 = sameTeam(t2code, teamCode);
    const teamIsFirst = isUs1;
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const sets = (m.Sets || []).map((s: any) => ({
      us: teamIsFirst ? s.FirstTeamScore : s.SecondTeamScore,
      them: teamIsFirst ? s.SecondTeamScore : s.FirstTeamScore,
      s1: s.FirstTeamScore,
      s2: s.SecondTeamScore,
    })).filter((s: { s1: number | null }) => s.s1 !== null);
    const t1Won = Boolean(m.FirstTeamWon);
    const t2Won = Boolean(m.SecondTeamWon);
    const hasWinner = t1Won || t2Won;
    allMatches[mid] = {
      matchId: mid,
      matchName: m.FullName,
      time: fmtTime(m.ScheduledStartDateTime),
      startRaw: m.ScheduledStartDateTime || '',
      court: m.Court?.Name || '',
      team1: t1name,
      team2: t2name,
      team1code: t1code,
      team2code: t2code,
      // Whether a real team (not a "1st-P2" / "Winner of…" placeholder) is slotted
      team1Real: !!t1?.Name,
      team2Real: !!t2?.Name,
      hasUs: isUs1 || isUs2,
      hasScores: m.HasScores || false,
      team1Won: t1Won,
      team2Won: t2Won,
      weWon: m.HasScores && hasWinner && (isUs1 || isUs2) ? (isUs1 ? t1Won : t2Won) : null,
      sets,
      depth,
      resolvedTeam1: m.HasScores
        ? (t1name.startsWith('Winner of') && node.TopSource?.Match?.HasScores
            ? (() => { const sm = node.TopSource.Match; return sm.FirstTeamWon ? (sm.FirstTeam?.Name || sm.FirstTeamText || t1name) : (sm.SecondTeam?.Name || sm.SecondTeamText || t1name); })()
            : t1name)
        : (m.FirstTeamText || t1name),
      resolvedTeam2: m.HasScores
        ? (t2name.startsWith('Winner of') && node.BottomSource?.Match?.HasScores
            ? (() => { const sm = node.BottomSource.Match; return sm.FirstTeamWon ? (sm.FirstTeam?.Name || sm.FirstTeamText || t2name) : (sm.SecondTeam?.Name || sm.SecondTeamText || t2name); })()
            : t2name)
        : (m.SecondTeamText || t2name),
      source1: m.FirstTeamText || '',
      source2: m.SecondTeamText || '',
      isWinnersSide: !/\bLoser\s+of\s+Match\s+\d+\b/i.test(m.FirstTeamText || t1name)
        && !/\bLoser\s+of\s+Match\s+\d+\b/i.test(m.SecondTeamText || t2name),
      topSourceId: node.TopSource?.Match?.MatchId || null,
      bottomSourceId: node.BottomSource?.Match?.MatchId || null,
      workTeam: m.WorkTeam?.Name || m.WorkTeamText || '',
    };
    collectMatches(node.TopSource, depth + 1);
    collectMatches(node.BottomSource, depth + 1);
  };

  for (const r of (bracketPlay.Roots || [])) {
    collectMatches(r, 0);
    collectMatches(r.TopSource, 1);
    collectMatches(r.BottomSource, 1);
  }

  if (Object.keys(allMatches).length === 0) return null;

  // Resolve "Winner of..." chains
  let changed = true;
  while (changed) {
    changed = false;
    for (const mid of Object.keys(allMatches)) {
      const match = allMatches[Number(mid)];
      if (match.resolvedTeam1.startsWith('Winner of') && match.topSourceId) {
        const src = allMatches[match.topSourceId];
        if (src?.hasScores) {
          const winner = src.team1Won ? (src.resolvedTeam1 || src.team1) : (src.resolvedTeam2 || src.team2);
          if (winner && !winner.startsWith('Winner of')) { match.resolvedTeam1 = winner; changed = true; }
        }
      }
      if (match.resolvedTeam2.startsWith('Winner of') && match.bottomSourceId) {
        const src = allMatches[match.bottomSourceId];
        if (src?.hasScores) {
          const winner = src.team1Won ? (src.resolvedTeam1 || src.team1) : (src.resolvedTeam2 || src.team2);
          if (winner && !winner.startsWith('Winner of')) { match.resolvedTeam2 = winner; changed = true; }
        }
      }
    }
  }

  // Build winners ladder (championship path): a match is on the pure winners
  // path only if no ancestor feeds in an INTERNAL "Loser of Match N" reference
  // from this same bracket. External entry seeds like "Loser of XBrkt#3M1" or
  // "Loser of R2G1ChBrkt#2M1" (from earlier Cross/Challenge brackets) are
  // Round 1 entries into Silver/Bronze brackets, NOT internal consolation drops.
  const isInternalLoserRef = (text: string): boolean =>
    /\bLoser\s+of\s+Match\s+\d+\b/i.test(text || '');

  const isPureWinnersMatch = (mid: number): boolean => {
    const m = allMatches[mid];
    if (!m) return false;
    if (isInternalLoserRef(m.source1 || m.team1) || isInternalLoserRef(m.source2 || m.team2)) return false;
    const topOk = !m.topSourceId || isPureWinnersMatch(m.topSourceId);
    const botOk = !m.bottomSourceId || isPureWinnersMatch(m.bottomSourceId);
    return topOk && botOk;
  };

  const winnersLadder: number[][] = [];
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const champMatch = Object.values(allMatches).find((m: any) => m.depth === 0 && isPureWinnersMatch(m.matchId));

  if (champMatch) {
    let currentLevel: number[] = [champMatch.matchId];
    while (currentLevel.length > 0) {
      winnersLadder.unshift(currentLevel);
      const nextLevel: number[] = [];
      for (const mid of currentLevel) {
        const m = allMatches[mid];
        if (m?.topSourceId && allMatches[m.topSourceId] && isPureWinnersMatch(m.topSourceId)) nextLevel.push(m.topSourceId);
        if (m?.bottomSourceId && allMatches[m.bottomSourceId] && isPureWinnersMatch(m.bottomSourceId)) nextLevel.push(m.bottomSourceId);
      }
      currentLevel = nextLevel;
    }
  }

  const stageLabels = (totalRounds: number, stageIdx: number): string => {
    const stagesFromFinal = totalRounds - 1 - stageIdx;
    if (stagesFromFinal === 0) return 'Championship';
    if (stagesFromFinal === 1) return 'Semifinals';
    if (stagesFromFinal === 2) return 'Quarterfinals';
    return `Round of ${Math.pow(2, stagesFromFinal + 1)}`;
  };

  // Order matches within a round by match number ("Match 1" before "Match 2"),
  // falling back to scheduled time.
  const mnum = (name: string) => { const x = (name || '').match(/(\d+)/); return x ? parseInt(x[1]) : 0; };
  const byMatchNo = (a: { matchName: string; time: string }, b: { matchName: string; time: string }) =>
    mnum(a.matchName) - mnum(b.matchName) || a.time.localeCompare(b.time);

  const winnersRounds = winnersLadder.map((mids, idx) => ({
    label: stageLabels(winnersLadder.length, idx),
    isChampPath: true,
    matches: mids.map((mid: number) => allMatches[mid]).filter(Boolean).sort(byMatchNo),
  }));

  const champMatchIds = new Set(winnersLadder.flat());
  const placementMatches = Object.values(allMatches)
    .filter((m: { matchId: number }) => !champMatchIds.has(m.matchId))
    .sort(byMatchNo);

  // Earliest scheduled match = when the bracket actually starts (the root is
  // the final, which is the LAST match — using it gave the wrong start time)
  const startRaws = Object.values(allMatches)
    .map((m: { startRaw: string }) => m.startRaw)
    .filter((r: string) => r && fmtTime(r))
    .sort();
  const startTime = startRaws.length ? fmtTime(startRaws[0]) : '';

  // A bracket is "populated" once real teams are slotted or any match is
  // scored — the UI's cue to show this scored view instead of the simple tree
  const populated = Object.values(allMatches).some(
    (m: { hasScores: boolean; team1Real: boolean; team2Real: boolean }) =>
      m.hasScores || (m.team1Real && m.team2Real),
  );

  const bracketName = bracketPlay.FullName;
  const range = bracketFinishRanges[bracketName];
  return {
    bracketName,
    completeName: bracketPlay.CompleteFullName,
    shortKey: bracketPlay.CompleteShortName || bracketPlay.ShortName || '',
    courts: (bracketPlay.Courts || []).map((c: { Name: string }) => c.Name),
    winnersRounds,
    placementMatches,
    totalMatches: Object.keys(allMatches).length,
    startTime,
    populated,
    finishRange: range ? { best: `${range.best}`, worst: `${range.worst}`, note: `${Object.keys(allMatches).length} matches in bracket` } : null,
  };
}

export function buildActiveBracket(input: ActiveBracketInput): object | null {
  const { current, past, allDaysPlays, teamCode, bracketFinishRanges } = input;

  // Find the bracket the team is currently in (or, if the tournament is
  // over, the last bracket they played in)
  let activeBracketPlayName: string | null = null;

  if (current && current.length > 0) {
    const currentPlay = current[0]?.Play;
    if (currentPlay?.Type === 1) activeBracketPlayName = currentPlay.FullName;
  }
  if (!activeBracketPlayName && past && past.length > 0) {
    for (let i = past.length - 1; i >= 0; i--) {
      if (past[i]?.Play?.Type === 1) {
        activeBracketPlayName = past[i].Play.FullName;
        break;
      }
    }
  }

  // Fallback: if the team is slotted directly into a bracket (e.g. a Round 1
  // Power Bracket before schedule/current populates or before play starts),
  // find that bracket directly in allDaysPlays.
  if (!activeBracketPlayName && teamCode) {
    for (let i = allDaysPlays.length - 1; i >= 0; i--) {
      for (const p of allDaysPlays[i].plays) {
        if (p.PlayType !== 1) continue;
        if (extractBracketTeams(p).some(t => sameTeam(teamKey(t), teamCode) || String(t.TeamId) === teamCode)) {
          activeBracketPlayName = p.FullName;
          break;
        }
      }
      if (activeBracketPlayName) break;
    }
  }

  if (!activeBracketPlayName) return null;

  // Find the bracket play data from our allDaysPlays — require PlayType === 1
  // so a bracket named e.g. "Red 1" never collides with a Day 1 pool "Red 1".
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  let bracketPlay: any = null;
  for (const dayData of allDaysPlays) {
    const found = dayData.plays.find((p: { PlayType: number; FullName: string }) => p.PlayType === 1 && p.FullName === activeBracketPlayName);
    if (found) { bracketPlay = found; break; }
  }

  return buildBracketViewFromPlay(bracketPlay, teamCode, bracketFinishRanges);
}

// Build the scored view for every bracket, keyed by bracket name. Later days
// win (the final-day version of a bracket is the live one). The UI uses these
// for all brackets except our own, which keeps the dedicated activeBracket.
export interface AllBracketViewsInput {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  brackets: { play: any }[];
  teamCode: string;
  bracketFinishRanges: FinishRangeMap;
}

export function buildAllBracketViews(input: AllBracketViewsInput): Record<string, object> {
  const { brackets, teamCode, bracketFinishRanges } = input;
  const out: Record<string, object> = {};
  for (const { play } of brackets) {
    const name = play?.FullName || play?.CompleteFullName;
    if (!name) continue;
    const view = buildBracketViewFromPlay(play, teamCode, bracketFinishRanges);
    if (view) out[name] = view;  // last day wins (don't skip if already present)
  }
  return out;
}

// Build Brackets-tab pool views for AES Round 2+ playoff / challenge pools
// (PlayType === 0) that either feed directly into a final-day bracket (e.g.
// 15 Open Challenge Pool 1 & 2 -> Gold Bracket, 14 Girls Round 2 Pool 1 & 2 ->
// Gold Bracket) or are explicitly named playoff/tier pools (Silver Pool, Bronze
// Pool, Challenge Pool). Regular multi-day re-pools (e.g. AAU Round 2 Pool 1-32)
// are NOT included unless directly referenced by a final-day bracket.
export interface PlayoffPoolViewsInput {
  allDaysPlays: DayPlays[];
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  finalBrackets: any[];
  teamCode: string;
}

function slotRefsPoolKey(slotText: string, shortKey: string): boolean {
  if (!slotText || !shortKey || shortKey.length < 3) return false;
  const escaped = shortKey.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return new RegExp(`(?:^|[-\\s])${escaped}(?:$|\\b)`, 'i').test(slotText);
}

export function buildPlayoffPoolViews(input: PlayoffPoolViewsInput): Record<string, object> {
  const { allDaysPlays, finalBrackets, teamCode } = input;
  const out: Record<string, object> = {};

  // Collect all slot texts from final-day brackets so we know which Round 2+
  // pools directly feed into Gold/Silver/etc. brackets.
  const finalSlotTexts: string[] = [];
  for (const b of finalBrackets) {
    for (const s of extractAllSources(b)) finalSlotTexts.push(s);
  }

  const tierPoolRe = /\b(challenge|gold|silver|bronze|copper|flight|playoff|championship)\b/i;

  for (const dayData of allDaysPlays) {
    const dayHasBrackets = dayData.plays.some((p: { PlayType: number }) => p.PlayType === 1);
    for (const play of dayData.plays) {
      if (play.PlayType !== 0) continue;
      const fullName: string = play.FullName || '';
      const completeName: string = play.CompleteFullName || fullName;
      const isRound2Plus = /\bRound\s+[2-9]\b/i.test(completeName);
      if (!isRound2Plus && !dayHasBrackets) continue;

      const shortKey: string = play.CompleteShortName || play.ShortName || '';
      const altShortKey: string = play.ShortName || '';
      const feedsFinalBracket = finalSlotTexts.some(
        st => slotRefsPoolKey(st, shortKey) || (altShortKey !== shortKey && slotRefsPoolKey(st, altShortKey)),
      );
      const isNamedPlayoffPool = tierPoolRe.test(fullName) && (isRound2Plus || dayHasBrackets);
      if (!feedsFinalBracket && !isNamedPlayoffPool) continue;

      // Disambiguate generic "Pool 1" in Round 2+ (e.g. "Round 2 Pool 1") so it
      // doesn't look like Saturday's Round 1 Pool 1.
      const roundMatch = completeName.match(/\b(Round\s+\d+)\b/i);
      const displayName = /^Pool\s+\d+$/i.test(fullName) && roundMatch
        ? `${roundMatch[1]} ${fullName}`
        : fullName || completeName;

      const rawTeams = play.Teams || [];
      const standings = buildPoolStandings(rawTeams, teamCode);
      const populated = rawTeams.some(
        (t: { TeamName?: string | null; MatchesWon?: number; MatchesLost?: number }) =>
          Boolean(t.TeamName) || ((t.MatchesWon || 0) + (t.MatchesLost || 0)) > 0,
      );

      out[displayName] = {
        bracketName: displayName,
        completeName,
        shortKey: shortKey || altShortKey,
        date: fmtDate(dayData.date),
        courts: (play.Courts || []).map((c: { Name: string }) => c.Name),
        winnersRounds: [{ label: 'Pool Teams & Standings', isChampPath: false, matches: [] }],
        placementMatches: [],
        poolStandings: standings,
        totalMatches: 0,
        startTime: '',
        populated,
        finishRange: null,
      };
    }
  }

  return out;
}
