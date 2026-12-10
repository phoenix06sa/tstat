import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { encodeEventId, sameTeam, teamKey, displayCode } from '@/lib/aes';
import { buildPoolStandings } from '@/lib/tournament/standings';
import { buildMatches, buildWorkAssignments } from '@/lib/tournament/matches';
import { buildFinishRanges, buildBracketPaths, normalizePoolKey } from '@/lib/tournament/bracket-paths';
import { buildActiveBracket, buildAllBracketViews } from '@/lib/tournament/active-bracket';
import { buildFinalStandings } from '@/lib/tournament/final-standings';
import { computePoolScenarios } from '@/lib/tournament/scenarios';
import { buildScheduleIcs, formatScheduleForChat } from '@/lib/tournament/schedule-export';
import type { BracketEntry, DayPlays } from '@/lib/tournament/types';

const fixturesDir = path.join(path.dirname(fileURLToPath(import.meta.url)), 'fixtures');

// eslint-disable-next-line @typescript-eslint/no-explicit-any
function loadFixture(name: string): any {
  return JSON.parse(fs.readFileSync(path.join(fixturesDir, `${name}.json`), 'utf8'));
}

// Replicate the thin orchestrator in app/api/tournament/route.ts against a fixture
function runPipeline(slug: string) {
  const fx = loadFixture(slug);
  const allDaysPlays: DayPlays[] = fx.allDaysPlays;
  const teamCode: string = fx.teamCode;

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const ourPools: { pool: any; day: string }[] = [];
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  let ourTeamInfo: any = null;
  const seenPoolKeys = new Set<string>();

  for (const dayData of allDaysPlays) {
    for (const pool of dayData.plays.filter((p: { PlayType: number }) => p.PlayType === 0)) {
      const found = (pool.Teams || []).find(
        (t: { TeamCode: string; TeamId: string | number }) =>
          (t.TeamCode && t.TeamCode.toLowerCase() === teamCode.toLowerCase()) || String(t.TeamId) === teamCode
      );
      if (found) {
        const pk = pool.CompleteFullName || pool.FullName || '';
        if (!seenPoolKeys.has(pk)) {
          seenPoolKeys.add(pk);
          ourPools.push({ pool, day: dayData.date });
        }
        if (!ourTeamInfo) ourTeamInfo = found;
      }
    }
  }

  assert.ok(ourPools.length > 0 && ourTeamInfo, `Team ${teamCode} should be found in ${slug}`);
  const teamId = String(ourTeamInfo.TeamId);
  const teamName: string = ourTeamInfo.TeamName;

  const playDates: Record<string, string> = {};
  for (const d of allDaysPlays) {
    for (const p of d.plays) {
      if (!p.FullName) continue;
      const typed = `${p.PlayType}:${p.FullName}`;
      if (!playDates[typed]) playDates[typed] = d.date;
      if (!playDates[p.FullName]) playDates[p.FullName] = d.date;
    }
  }

  const allBrackets: BracketEntry[] = [];
  for (const d of allDaysPlays) {
    for (const p of d.plays) {
      if (p.PlayType === 1) allBrackets.push({ date: d.date, play: p });
    }
  }

  const finalDay =
    [...allDaysPlays].reverse().find(d => d.plays.some((p: { PlayType: number }) => p.PlayType === 1)) ||
    allDaysPlays[allDaysPlays.length - 1];
  const finalBrackets = finalDay ? finalDay.plays.filter((p: { PlayType: number }) => p.PlayType === 1) : [];
  const { bracketFinishRanges, totalTeams } = buildFinishRanges(finalBrackets);

  const seedPool = ourPools[ourPools.length - 1].pool;
  const poolKey = normalizePoolKey(seedPool.CompleteFullName || seedPool.FullName || '');

  const standings = buildPoolStandings(ourPools[0].pool.Teams || [], teamCode);
  const matches = buildMatches(fx.past, fx.current, teamId, playDates);
  const workAssignments = buildWorkAssignments(fx.work);
  const paths = buildBracketPaths({
    allBrackets,
    allDaysPlays,
    rawTeams: seedPool.Teams || [],
    teamCode,
    teamName,
    poolKey,
    bracketFinishRanges,
  });
  const activeBracket = buildActiveBracket({
    current: fx.current,
    past: fx.past,
    allDaysPlays,
    teamCode,
    bracketFinishRanges,
  });
  const activeBrackets = buildAllBracketViews({ brackets: allBrackets, teamCode, bracketFinishRanges });
  const finalStandings = buildFinalStandings(finalDay, teamName);

  return {
    fx,
    ourPools,
    standings,
    matches,
    workAssignments,
    paths,
    activeBracket,
    activeBrackets,
    finalStandings,
    totalTeams,
  };
}

test('AES helpers: encodeEventId, teamKey, sameTeam, displayCode', () => {
  assert.equal(encodeEventId(46742), 'PTAwMDAwNDY3NDI90');
  assert.equal(encodeEventId(41240), 'PTAwMDAwNDEyNDA90');
  assert.equal(sameTeam('', ''), false);
  assert.equal(sameTeam(null, undefined), false);
  assert.equal(sameTeam('g15ausel1ls', 'G15AUSEL1LS'), true);
  assert.equal(teamKey({ TeamId: -50179, TeamCode: '' }), '-50179');
  assert.equal(displayCode({ TeamId: -50179, TeamCode: '' }), '');
  assert.equal(teamKey({ TeamId: null, TeamCode: '' }), '');
});

test('Lone Star Regionals 14 Bid: baseline 64-team explicit ranks & tiebreaker', () => {
  const res = runPipeline('lsr-14bid');
  assert.equal(res.ourPools.length, 1);
  assert.equal(res.totalTeams, 64);
  assert.equal(res.finalStandings.length, 64);
  const us = res.standings.find(s => s.isUs);
  assert.ok(us);
  assert.equal(us.matchesWon, 1);
  assert.equal(us.matchesLost, 2);
  assert.match(us.tiebreaker || '', /set %/i);
  assert.ok(res.activeBracket, 'Active bracket should resolve');
});

test('SLC Showdown 14L: re-pooling (2 pools) and tied final ranks', () => {
  const res = runPipeline('slc-14l');
  assert.equal(res.ourPools.length, 2);
  assert.equal(res.totalTeams, 62);
  assert.equal(res.finalStandings.length, 62);
  assert.ok(res.finalStandings.some(s => s.tied), 'Elimination bracket ties should be flagged');
});

test('USAV JNCs 14 USA: multi-stage re-pool + challenge + divisions', () => {
  const res = runPipeline('usav-14usa');
  assert.equal(res.ourPools.length, 2);
  assert.equal(res.totalTeams, 48);
  assert.equal(res.finalStandings.length, 48);
  assert.ok(res.paths.bracketCards.length > 0);
  const usFinal = res.finalStandings.find(s => s.isUs);
  assert.ok(usFinal, 'Our team should appear in final standings');
});

test('SLC Showdown 14 Open: 2-team Gold, standalone 5th-place bracket, rank gaps', () => {
  const res = runPipeline('slc-14open');
  assert.equal(res.ourPools.length, 2);
  assert.equal(res.totalTeams, 24);
  assert.equal(res.finalStandings.length, 22);
});

test('adidas Lone Star Classic 2 (14 Bid): direct-to-bracket, 123 teams', () => {
  const res = runPipeline('alsc2-14bid');
  assert.equal(res.ourPools.length, 2);
  assert.equal(res.totalTeams, 123);
  assert.equal(res.finalStandings.length, 123);
});

test('adidas Lone Star Classic 2 (14s): refinement 5th-place bracket & unscheduled final', () => {
  const res = runPipeline('alsc2-14s');
  assert.equal(res.ourPools.length, 2);
  assert.equal(res.totalTeams, 31);
  assert.equal(res.finalStandings.length, 31);
});

test('FAST Pre Nationals 14&U: 16-team live Sunday-bracket rendering', () => {
  const res = runPipeline('fast-pre-natls-14u');
  assert.equal(res.ourPools.length, 1);
  assert.equal(res.totalTeams, 16);
  assert.equal(res.finalStandings.length, 16);
  assert.ok(res.activeBracket, 'Active bracket should resolve');
});

test('AAU Girls Nationals Wave 1 (12 Classic): 131 teams, 3 re-pool rounds -> multi-stage divisions', () => {
  const res = runPipeline('aau-12classic');
  assert.equal(res.ourPools.length, 3);
  assert.equal(res.totalTeams, 131);
  assert.equal(res.finalStandings.length, 131);
  assert.ok(res.paths.bracketCards.length > 0);
});

test('USAV JNCs 14 American (Roots): 48 teams, 2 re-pool rounds', () => {
  const res = runPipeline('usav-14american');
  assert.equal(res.ourPools.length, 2);
  assert.equal(res.totalTeams, 48);
  assert.equal(res.finalStandings.length, 48);
  const usFinal = res.finalStandings.find(s => s.isUs);
  assert.ok(usFinal, 'Roots 14-1 Green should appear in final standings');
});

test('Texas Showdown High School: negative IDs, empty TeamCode, no false isUs highlights', () => {
  const res = runPipeline('tx-showdown-hs');
  assert.equal(res.ourPools.length, 2);
  assert.equal(res.standings.filter(s => s.isUs).length, 1);
  assert.equal(res.standings.every(s => s.displayCode === ''), true);
  // Team-agnostic division call (teamCode='') must highlight 0 teams
  const agnostic = buildPoolStandings(res.ourPools[0].pool.Teams || [], '');
  assert.equal(agnostic.filter(s => s.isUs).length, 0);
});

test('South Texas Power League #1 (16 Girls): color-named pools, short-code refs, NaN stats, null slot', () => {
  const res = runPipeline('stpl1-16g');
  assert.equal(res.ourPools.length, 1);
  assert.equal(res.totalTeams, 32);
  assert.equal(res.matches.length, 3);
  assert.equal(res.workAssignments.length, 1);

  // Pre-game "NaN" strings must coerce to null (not string "NaN")
  for (const s of res.standings) {
    assert.equal(s.setPercent, null);
    assert.equal(s.pointRatio, null);
    assert.equal(s.tiebreaker, null);
  }

  // Short-code refs ("1st-R1R1".."4th-R1R1") must map to Red 1..Red 4
  assert.deepEqual(
    res.paths.futurePaths.map(f => f.nextPlay),
    ['Red 1', 'Red 2', 'Red 3', 'Red 4']
  );
  assert.ok(res.paths.projection, 'Projected Path tree should populate for color-named pools');
  assert.equal(res.paths.projection?.branches.length, 4);

  const directCards = res.paths.bracketCards.filter(c => c.relation === 'direct');
  assert.deepEqual(
    directCards.map(c => c.bracketName),
    ['Red 1', 'Red 2', 'Red 3', 'Red 4']
  );

  // Unfilled "Seed 20" slot in Round 1 White 4 must not crash buildPoolStandings
  const white4 = res.fx.allDaysPlays[0].plays.find((p: { FullName: string }) => p.FullName === 'White 4');
  const white4Standings = buildPoolStandings(white4.Teams || [], '');
  assert.equal(white4Standings.length, 4);
  assert.ok(white4Standings.some(s => s.teamName === 'Seed 20'));

  // Sunday bracket "Red 1" must NOT collide with Saturday pool "Red 1" in buildActiveBracket
  const fakeSundayCurrent = [{ Play: { Type: 1, FullName: 'Red 1' }, Matches: [] }];
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const active: any = buildActiveBracket({
    current: fakeSundayCurrent,
    past: [],
    allDaysPlays: res.fx.allDaysPlays,
    teamCode: 'g15ausel1ls',
    bracketFinishRanges: { 'Red 1': { best: 1, worst: 4 } },
  });
  assert.ok(active, 'buildActiveBracket must find Day 2 Red 1 bracket, not Day 1 Red 1 pool');
  assert.equal(active.bracketName, 'Red 1');
  assert.equal(active.totalMatches, 4);
});

test('Pool scenario math: pre-pool bounds, 1st eliminated when opponent is 3-0, clinched 2nd', () => {
  // 4-team pool before play: 3-0 clinches 1st, 0-3 finishes 4th
  const pre = computePoolScenarios('Round 1 Red 1', [
    { teamName: 'Us', isUs: true, matchesWon: 0, matchesLost: 0 },
    { teamName: 'B', isUs: false, matchesWon: 0, matchesLost: 0 },
    { teamName: 'C', isUs: false, matchesWon: 0, matchesLost: 0 },
    { teamName: 'D', isUs: false, matchesWon: 0, matchesLost: 0 },
  ]);
  assert.equal(pre.rows.length, 4);
  assert.equal(pre.rows[0].clinched, true);
  assert.equal(pre.rows[0].bestPlace, 1);
  assert.equal(pre.rows[0].worstPlace, 1);
  assert.equal(pre.rows[3].clinched, true);
  assert.equal(pre.rows[3].bestPlace, 4);
  assert.equal(pre.rows[3].worstPlace, 4);

  // Mid-pool: Team B already finished 3-0, Team D is 0-2, Us & C are 1-1
  const mid = computePoolScenarios('Round 1 Red 1', [
    { teamName: 'B', isUs: false, matchesWon: 3, matchesLost: 0 },
    { teamName: 'Us', isUs: true, matchesWon: 1, matchesLost: 1 },
    { teamName: 'C', isUs: false, matchesWon: 1, matchesLost: 1 },
    { teamName: 'D', isUs: false, matchesWon: 0, matchesLost: 2 },
  ]);
  assert.equal(mid.bestReachable, 2);
  assert.match(mid.statusBanner || '', /1st place is already out of reach/i);
  const winOut = mid.rows.find(r => r.wins === 2);
  assert.ok(winOut);
  assert.equal(winOut.bestPlace, 2);
  assert.equal(winOut.worstPlace, 2);
  assert.equal(winOut.clinched, true);
});

test('Schedule export: chat summary and valid ICS calendar output', () => {
  const res = runPipeline('stpl1-16g');
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const data: any = {
    team: 'Austin Select 15-1',
    teamId: '235003',
    event: 'South Texas Power League #1',
    venue: 'Local Venues',
    division: '16 Girls',
    poolName: 'Round 1 Red 1',
    poolCourt: 'VSCB Ct 33',
    matches: res.matches,
    workAssignments: res.workAssignments,
  };
  const chat = formatScheduleForChat(data, 'https://example.com/?event=PTAwMDAwNDY3NDI90');
  assert.match(chat, /Austin Select 15-1/);
  assert.match(chat, /NL Juvenil Menor/);
  assert.match(chat, /Work \/ Ref/);
  assert.match(chat, /Live tracker: https:\/\/example\.com/);

  const ics = buildScheduleIcs(data, 'https://example.com/');
  assert.match(ics, /^BEGIN:VCALENDAR/);
  assert.equal((ics.match(/BEGIN:VEVENT/g) || []).length, 4, '3 matches + 1 work assignment = 4 VEVENTs');
  assert.match(ics, /END:VCALENDAR\r\n$/);
});
