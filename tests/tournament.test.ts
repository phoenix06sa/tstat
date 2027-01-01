import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { encodeEventId, sameTeam, teamKey, displayCode, extractBracketTeams } from '@/lib/aes';
import {
  isOttoEvent,
  stripOttoPrefix,
  encodeOttoEvent,
  ottoTsToLocalIso,
  parseOttoEventNotes,
  buildOttoTournamentData,
  buildOttoDivisionData,
} from '@/lib/otto';
import { buildPoolStandings } from '@/lib/tournament/standings';
import { buildMatches, buildWorkAssignments } from '@/lib/tournament/matches';
import { buildFinishRanges, buildBracketPaths, normalizePoolKey } from '@/lib/tournament/bracket-paths';
import { buildActiveBracket, buildAllBracketViews, buildPlayoffPoolViews } from '@/lib/tournament/active-bracket';
import { buildFinalStandings } from '@/lib/tournament/final-standings';
import { computePoolScenarios } from '@/lib/tournament/scenarios';
import { buildScheduleIcs, formatScheduleForChat } from '@/lib/tournament/schedule-export';
import { CARD_H, BYE_H, computeBracketTreeLayout } from '@/lib/tournament/bracket-tree-layout';
import { buildUnifiedBracketGroups } from '@/lib/tournament/bracket-groups';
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

test('OTTO Event helpers: prefix detection, local-as-UTC timestamps, HTML notes', () => {
  assert.equal(isOttoEvent('otto:c6aa1824a'), true);
  assert.equal(isOttoEvent('otto:270045'), true);
  assert.equal(isOttoEvent('PTAwMDAwNDY3NDI90'), false);
  assert.equal(stripOttoPrefix('otto:c6aa1824a'), 'c6aa1824a');
  assert.equal(encodeOttoEvent('270045'), 'otto:270045');
  assert.equal(encodeOttoEvent('otto:c6aa1824a'), 'otto:c6aa1824a');

  // OTTO encodes venue-local 8:00 AM / 9:00 AM as UTC epoch seconds/ms
  assert.equal(ottoTsToLocalIso(1797062400), '2026-12-12T08:00:00');
  assert.equal(ottoTsToLocalIso(1797152400), '2026-12-13T09:00:00');
  assert.equal(ottoTsToLocalIso(1797148800000), '2026-12-13T08:00:00');
  assert.equal(ottoTsToLocalIso(0), '');

  const notes = parseOttoEventNotes('<p>VolleyStation &amp; paper&nbsp;sheets.</p><p>Doors open 7:30 AM.</p>');
  assert.equal(notes.length, 1);
  assert.equal(notes[0].title, 'Event Notes');
  assert.match(notes[0].text, /VolleyStation & paper sheets\./);
  assert.match(notes[0].text, /Doors open 7:30 AM\./);
});

test('OTTO Event upcoming tournament: 2026 FAST Warm Up 12 Club (pools, future paths, Gold bracket, seeds)', () => {
  const bundle = loadFixture('otto-fast-warmup-12c');
  // Hou Stellar 12 Elite (team_id 392953, Pool 1)
  const team = bundle.standings.find((s: { team_id: string }) => s.team_id === '392953');
  assert.ok(team, 'fixture must contain Hou Stellar 12 Elite');

  const data = buildOttoTournamentData(bundle, team.team_code || team.team_id);
  assert.ok(data, 'buildOttoTournamentData should resolve team');
  assert.equal(data.event, '2026 FAST Warm Up');
  assert.equal(data.division, '12 Club');
  assert.equal(data.venue, 'FAST Complex');
  assert.equal(data.totalTeams, 12);
  assert.equal(data.poolName, 'Round 1 Pool 1');
  assert.equal(data.poolStandings.length, 4);
  assert.equal(data.poolStandings.filter(s => s.isUs).length, 1);

  // 4-team pool -> 3 pool matches + at least 1 work assignment, starting at 8:00 AM
  assert.equal(data.matches.length, 3);
  assert.equal(data.matches[0].time, '8:00 AM');
  assert.equal(data.matches[0].isPoolPlay, true);
  assert.ok(data.workAssignments.length >= 1, 'team should have pool work assignments');

  // 4 finish ranks -> 1st & 2nd to Gold Bracket, 3rd to Silver Pool, 4th to Bronze Pool
  assert.equal(data.futurePaths.length, 4);
  assert.equal(data.futurePaths[0].nextType, 'bracket');
  assert.equal(data.futurePaths[0].nextPlay, 'Gold Bracket');
  assert.equal(data.futurePaths[0].time, '9:00 AM');
  assert.equal(data.futurePaths[0].workTime, '8:00 AM');
  assert.equal(data.futurePaths[2].nextType, 'pool');
  assert.match(data.futurePaths[2].nextPlay, /Silver/i);

  // Bracket cards & projection tree (Gold Bracket + Sunday Silver Pool & Bronze Pool)
  assert.equal(data.bracketCards.length, 3);
  assert.equal(data.bracketCards[0].bracketName, 'Gold Bracket');
  assert.equal(data.bracketCards[0].finishRange, '1st–6th');
  assert.equal(data.bracketCards[0].relation, 'direct');
  assert.ok(data.bracketCards[0].bracketRounds.length >= 2);
  assert.ok(data.bracketCards.some(c => /Silver Pool/i.test(c.bracketName) && c.finishRange === '7th–9th'));
  assert.ok(data.bracketCards.some(c => /Bronze Pool/i.test(c.bracketName) && c.finishRange === '10th–12th'));
  assert.ok(data.projection && data.projection.branches.length === 4);

  // Event notes parsed cleanly from HTML
  assert.equal(data.eventNotes.length, 1);
  assert.match(data.eventNotes[0].text, /VolleyStation/);

  // Division view: 5 pools (3 Day 1 + 2 Day 2) and 12 starting seeds
  const div = buildOttoDivisionData({
    eventName: bundle.eventEsw.long_name,
    standings: bundle.standings,
    poolBrackets: bundle.poolBrackets,
    courts: bundle.courts,
  });
  assert.equal(div.pools.length, 5);
  assert.equal(div.seeds.length, 12);
  assert.equal(div.seeds[0].seed, 1);
  assert.equal(div.poolPlayComplete, false);
});

test('OTTO Event completed tournament: Skyline Classic 16 Girls (scored matches, active bracket, final standings)', () => {
  const bundle = loadFixture('otto-skyline-classic-16g');
  // BCS Skyline H 16 White (team_id 436233, 1st in Pool 1 -> Gold Bracket)
  const data = buildOttoTournamentData(bundle, '436233');
  assert.ok(data, 'should resolve team by numeric team_id as well as team_code');
  assert.equal(data.event, 'Skyline Classic Season Opener');
  assert.equal(data.division, '16 Girls');
  assert.equal(data.poolStandings.length, 3);
  assert.equal(data.poolStandings[0].isUs, true);
  assert.equal(data.poolStandings[0].finishRank, 1);
  assert.equal(data.poolStandings[0].matchesWon, 2);

  // Scored pool + bracket matches
  const poolMatches = data.matches.filter(m => m.isPoolPlay);
  const bracketMatches = data.matches.filter(m => !m.isPoolPlay);
  assert.equal(poolMatches.length, 2);
  assert.ok(poolMatches.every(m => m.hasScores && m.sets.length >= 2 && m.weWon === true));
  assert.ok(bracketMatches.length >= 1, 'team should have Gold bracket matches');
  assert.ok(bracketMatches.every(m => m.hasScores && m.sets.length >= 2));

  // Active bracket & all brackets populated
  assert.ok(data.activeBracket, 'activeBracket should be populated for Gold bracket team');
  assert.equal(data.activeBracket.bracketName, 'Gold Bracket');
  assert.equal(data.activeBracket.populated, true);
  assert.equal(data.bracketCards.length, 3);

  // Official final standings present
  assert.equal(data.finalStandings.length, 9);
  assert.equal(data.finalStandings[0].overallRank, 1);
  assert.equal(data.finalStandings.filter(s => s.isUs).length, 1);

  const div = buildOttoDivisionData({
    eventName: bundle.eventEsw.long_name,
    standings: bundle.standings,
    poolBrackets: bundle.poolBrackets,
    courts: bundle.courts,
  });
  assert.equal(div.poolPlayComplete, true);
});

test('Live pool scenarios: STPL #1 Red 1 snapshot (2-1 waiting on SA Juniors vs NL) eliminates 1st & 4th and gives rooting guide', () => {
  // Exact live snapshot from Dec 12, 2026 ~8:00 PM during Match 6 (SA Juniors vs NL)
  const snap = computePoolScenarios('Round 1 Red 1', [
    { teamName: 'SA Juniors 16 Adidas', isUs: false, matchesWon: 2, matchesLost: 0, setsWon: 4, setsLost: 0, setPercent: 1.0, pointRatio: 1.4286 },
    { teamName: 'Austin Select 15-1', isUs: true, matchesWon: 2, matchesLost: 1, setsWon: 4, setsLost: 2, setPercent: 0.6667, pointRatio: 1.0530 },
    { teamName: 'NL Juvenil Menor', isUs: false, matchesWon: 1, matchesLost: 1, setsWon: 2, setsLost: 2, setPercent: 0.5, pointRatio: 1.1446 },
    { teamName: 'SA Force 16 Darkside', isUs: false, matchesWon: 0, matchesLost: 3, setsWon: 0, setsLost: 6, setPercent: 0.0, pointRatio: 0.6733 },
  ]);

  // Pool is NOT complete yet even though our 3 matches are done!
  assert.equal(snap.complete, false);
  assert.equal(snap.ourMatchesDone, true);
  assert.equal(snap.waitingOnOthers, true);

  // Strictly fighting for 2nd or 3rd: 1st is eliminated (Set % / Point Ratio) and 4th is clinched above
  assert.equal(snap.bestReachable, 2);
  assert.equal(snap.worstReachable, 3);
  assert.deepEqual(snap.reachableRanks, [2, 3]);
  assert.deepEqual(snap.eliminatedAbove, [1]);
  assert.deepEqual(snap.clinchedAbove, [4]);
  assert.match(snap.statusBanner || '', /2nd–3rd/);

  // Live rooting guide should group SA Juniors wins + NL 2-1 cleanly into "takes 1 set -> 2nd"
  assert.ok(snap.rootingGuide, 'rootingGuide should be generated for final undecided pool match');
  assert.equal(snap.rootingGuide.matchLabel, 'SA Juniors 16 Adidas vs. NL Juvenil Menor');
  assert.match(snap.rootingGuide.headline, /SA Juniors 16 Adidas.*take 1 set/i);
  assert.equal(snap.rootingGuide.outcomes.length, 2);
  assert.equal(snap.rootingGuide.outcomes[0].favorable, true);
  assert.equal(snap.rootingGuide.outcomes[0].bestPlace, 2);
  assert.equal(snap.rootingGuide.outcomes[0].worstPlace, 2);
  assert.equal(snap.rootingGuide.outcomes[1].favorable, false);
  assert.equal(snap.rootingGuide.outcomes[1].likelyPlace, 3);
});

test('Live pool scenarios: 1st stays alive when our point ratio leads, and locks 2nd when set % protects us', () => {
  // Case A: We finished 2-1 (4-2) with a huge 1.38 point ratio while both remaining teams are lower -> 1st IS reachable on a 2-0 upset!
  const aliveForFirst = computePoolScenarios('Round 1 Pool A', [
    { teamName: 'Us', isUs: true, matchesWon: 2, matchesLost: 1, setsWon: 4, setsLost: 2, setPercent: 0.6667, pointRatio: 1.38 },
    { teamName: 'Alpha', isUs: false, matchesWon: 2, matchesLost: 0, setsWon: 4, setsLost: 0, setPercent: 1.0, pointRatio: 1.15 },
    { teamName: 'Beta', isUs: false, matchesWon: 1, matchesLost: 1, setsWon: 2, setsLost: 2, setPercent: 0.5, pointRatio: 0.96 },
    { teamName: 'Gamma', isUs: false, matchesWon: 0, matchesLost: 3, setsWon: 0, setsLost: 6, setPercent: 0.0, pointRatio: 0.65 },
  ]);
  assert.equal(aliveForFirst.waitingOnOthers, true);
  assert.equal(aliveForFirst.bestReachable, 1, '1st must stay reachable when our point ratio can win a 3-way tie');
  assert.equal(aliveForFirst.worstReachable, 2, 'Alpha at 1.15 losing 0-2 cannot stay above our 1.38, so we clinched at least 2nd');
  assert.deepEqual(aliveForFirst.clinchedAbove, [3, 4]);

  // Case B: Already locked into 2nd on Set % regardless of final match (Alpha 3-0 done, Beta 1-1 at 2-3 sets plays 0-2 Gamma)
  const lockedSecond = computePoolScenarios('Round 1 Pool B', [
    { teamName: 'Alpha', isUs: false, matchesWon: 3, matchesLost: 0, setsWon: 6, setsLost: 0, setPercent: 1.0, pointRatio: 1.5 },
    { teamName: 'Us', isUs: true, matchesWon: 2, matchesLost: 1, setsWon: 4, setsLost: 2, setPercent: 0.6667, pointRatio: 1.1 },
    { teamName: 'Beta', isUs: false, matchesWon: 1, matchesLost: 1, setsWon: 2, setsLost: 3, setPercent: 0.4, pointRatio: 0.95 },
    { teamName: 'Gamma', isUs: false, matchesWon: 0, matchesLost: 2, setsWon: 1, setsLost: 4, setPercent: 0.2, pointRatio: 0.7 },
  ]);
  assert.equal(lockedSecond.waitingOnOthers, true);
  assert.equal(lockedSecond.bestReachable, 2);
  assert.equal(lockedSecond.worstReachable, 2);
  assert.deepEqual(lockedSecond.reachableRanks, [2]);
  assert.deepEqual(lockedSecond.eliminatedAbove, [1]);
  assert.deepEqual(lockedSecond.clinchedAbove, [3, 4]);
  assert.match(lockedSecond.statusBanner || '', /Locked into 2nd/i);

  // Case C: Completed pool locks strictly to official finishRank
  const done = computePoolScenarios('Round 1 Red 1', [
    { teamName: 'SA Juniors 16 Adidas', isUs: false, matchesWon: 3, matchesLost: 0, setsWon: 6, setsLost: 1, finishRank: 1 },
    { teamName: 'Austin Select 15-1', isUs: true, matchesWon: 2, matchesLost: 1, setsWon: 4, setsLost: 2, finishRank: 2, finishRankText: '2nd' },
    { teamName: 'NL Juvenil Menor', isUs: false, matchesWon: 1, matchesLost: 2, setsWon: 3, setsLost: 4, finishRank: 3 },
    { teamName: 'SA Force 16 Darkside', isUs: false, matchesWon: 0, matchesLost: 3, setsWon: 0, setsLost: 6, finishRank: 4 },
  ]);
  assert.equal(done.complete, true);
  assert.equal(done.waitingOnOthers, false);
  assert.deepEqual(done.reachableRanks, [2]);
});

test('OTTO Event mixed Sunday pools + brackets: 2026 FAST Warm Up 15 Open (AJV 15 adidas)', () => {
  const bundle = loadFixture('otto-fast-warmup-15o');
  const data = buildOttoTournamentData(bundle, 'G15AJVBA1LS');
  assert.ok(data, 'should resolve AJV 15 adidas');
  assert.equal(data.event, '2026 FAST Warm Up');
  assert.equal(data.division, '15 Open');
  assert.equal(data.pools.length, 2, 'AJV played Saturday Pool 2 + Sunday Gold B Pool');

  // Projected Path for Sunday Gold B Pool must show ALL 3 places (1st advances, 2nd & 3rd complete)
  assert.equal(data.futurePaths.length, 3);
  assert.equal(data.futurePaths[0].rank, 1);
  assert.equal(data.futurePaths[0].nextPlay, 'Gold Championship Bracket');
  assert.equal(data.futurePaths[1].rank, 2);
  assert.match(data.futurePaths[1].nextPlay, /complete/i);
  assert.equal(data.futurePaths[2].rank, 3);
  assert.match(data.futurePaths[2].nextPlay, /complete/i);
  assert.ok(data.projection && data.projection.branches.length === 3);

  // Bracket Play cards must include Gold Championship + Gold A + Gold B Pool + Gold C Pool + Silver A + Silver B
  const divisionCards = data.bracketCards.filter(c => c.finishRange);
  const crossoverCards = data.bracketCards.filter(c => !c.finishRange);
  assert.equal(crossoverCards.length, 3, 'Saturday Crossover 1-3 belong in Crossover Rounds');
  const divNames = divisionCards.map(c => c.bracketName);
  assert.ok(divNames.includes('Gold Championship Bracket'), `missing Gold Championship in ${divNames}`);
  assert.ok(divNames.includes('Gold A Bracket'), `missing Gold A in ${divNames}`);
  assert.ok(divNames.includes('Gold B Pool'), `missing Gold B Pool in ${divNames}`);
  assert.ok(divNames.includes('Gold C Pool'), `missing Gold C Pool in ${divNames}`);
  assert.ok(divNames.includes('Silver A Bracket'), `missing Silver A in ${divNames}`);
  assert.ok(divNames.includes('Silver B Bracket'), `missing Silver B in ${divNames}`);
  // Gold Championship should stay a live prediction (not suppressed by Gold B Pool)
  const champCard = divisionCards.find(c => c.bracketName === 'Gold Championship Bracket')!;
  assert.equal(champCard.relation, 'direct');
  assert.match(champCard.detail, /1st in Round 2 Gold B Pool/i);
  assert.equal(divisionCards.find(c => c.bracketName === 'Gold B Pool')!.confirmed, false);
});

test('AES-style bracket tree layout: zero overlaps and exact connectors for Otto 6-team bye, 3-team bye, and AES 4-team brackets', () => {
  const assertNoColumnOverlap = (nodes: ReturnType<typeof computeBracketTreeLayout>['nodes']) => {
    const byCol = new Map<number, typeof nodes>();
    for (const n of nodes) {
      if (!byCol.has(n.col)) byCol.set(n.col, []);
      byCol.get(n.col)!.push(n);
    }
    for (const colNodes of byCol.values()) {
      colNodes.sort((a, b) => a.y - b.y);
      for (let i = 1; i < colNodes.length; i++) {
        assert.ok(
          colNodes[i].y >= colNodes[i - 1].y + CARD_H,
          `overlap detected in col ${colNodes[i].col}: ${colNodes[i - 1].y} vs ${colNodes[i].y}`,
        );
      }
    }
  };

  // 1) OTTO Event 6-team Gold bracket with 2 first-round byes (2026 FAST Warm Up 12 Club)
  const b12 = loadFixture('otto-fast-warmup-12c');
  const d12 = buildOttoTournamentData(b12, '392953')!;
  const gold12 = d12.activeBrackets['Gold Bracket'];
  assert.ok(gold12, 'Gold Bracket view should exist');
  const layout12 = computeBracketTreeLayout(gold12.winnersRounds);
  assert.equal(layout12.columnHeaders.length, 3, '6-team bracket has Quarterfinals -> Semifinals -> Final');
  assert.equal(layout12.nodes.length, 5, '6-team single-elim winners side has 5 matches');
  assert.equal(layout12.byes.length, 2, '6-team bracket draws 2 explicit Round 1 BYE slots');
  assert.equal(layout12.connectors.length, 6, '2 QF->SF + 2 BYE->SF + 2 SF->Final connectors');
  assert.ok(gold12.winnersRounds[0].matches[0].workTeam, 'workTeam should be populated for Otto bracket matches');
  assertNoColumnOverlap(layout12.nodes);
  // Check BYE boxes don't overlap matches in Col 0 either
  const col0Boxes = [
    ...layout12.nodes.filter(n => n.col === 0).map(n => ({ y: n.y, h: CARD_H })),
    ...layout12.byes.filter(b => b.col === 0).map(b => ({ y: b.y, h: BYE_H })),
  ].sort((a, b) => a.y - b.y);
  for (let i = 1; i < col0Boxes.length; i++) {
    assert.ok(col0Boxes[i].y >= col0Boxes[i - 1].y + col0Boxes[i - 1].h, 'BYE slot overlaps match in col 0');
  }

  // 2) OTTO Event 3-team Championship bracket with 1 bye (2026 FAST Warm Up 15 Open)
  const b15 = loadFixture('otto-fast-warmup-15o');
  const d15 = buildOttoTournamentData(b15, 'G15AJVBA1LS')!;
  const champ15 = d15.activeBrackets['Gold Championship Bracket'];
  assert.ok(champ15);
  const layout15 = computeBracketTreeLayout(champ15.winnersRounds);
  assert.equal(layout15.columnHeaders.length, 2, '3-team bracket has Semifinals -> Final');
  assert.equal(layout15.nodes.length, 2);
  assert.equal(layout15.byes.length, 1, '3-team bracket draws 1 explicit Round 1 BYE slot');
  assert.equal(layout15.connectors.length, 2, '1 SF->Final + 1 BYE->Final connector');
  assertNoColumnOverlap(layout15.nodes);

  // 3) Unified tier stitching on 15 Open: Gold A + Gold B Pool + Gold C Pool + Gold Championship -> 1 Gold tab; Silver A + B -> 1 Silver tab!
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const groups15 = buildUnifiedBracketGroups(d15 as any);
  assert.equal(groups15.length, 3, '15 Open should collapse 9 brackets/pools into 3 clean tabs: Gold, Silver, Crossovers');
  const goldGrp = groups15[0];
  assert.equal(goldGrp.label, 'Gold');
  assert.equal(goldGrp.trees.length, 1, 'Gold A + Gold Championship stitched into 1 continuous Gold tree');
  assert.equal(goldGrp.feederPools.length, 2, 'Gold B Pool and Gold C Pool bundled inside Gold tab');
  const stitchedLayout = computeBracketTreeLayout(goldGrp.trees[0].view.winnersRounds);
  assert.equal(stitchedLayout.columnHeaders.length, 3, 'Stitched Gold tree has 3 rounds: Quarterfinals -> Semifinals -> Final');
  assert.equal(stitchedLayout.nodes.length, 5, 'Gold A (3 winners matches) + Gold Championship (2 matches) = 5 stitched nodes');
  assertNoColumnOverlap(stitchedLayout.nodes);

  const silverGrp = groups15[1];
  assert.equal(silverGrp.label, 'Silver');
  assert.equal(silverGrp.trees.length, 2, 'Silver A and Silver B grouped onto 1 Silver tab');
  assert.equal(groups15[2].label, 'Crossovers');

  // 4) AES 4-team bracket (South Texas Power League #1 Red 1)
  const res = runPipeline('stpl1-16g');
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const aesRed1: any = res.activeBrackets['Red 1'];
  assert.ok(aesRed1, 'AES Red 1 bracket view should exist');
  const layoutAes = computeBracketTreeLayout(aesRed1.winnersRounds);
  assert.equal(layoutAes.columnHeaders.length, 2, '4-team bracket has Semifinals -> Final');
  assert.equal(layoutAes.nodes.length, 3);
  assert.equal(layoutAes.byes.length, 0);
  assert.equal(layoutAes.connectors.length, 2);
  assert.ok(aesRed1.winnersRounds[0].matches[0].workTeam, 'workTeam should be populated for AES bracket matches');
  assertNoColumnOverlap(layoutAes.nodes);
});

test('AES Power Bracket teams (Winter Smash 2026 15 Girls): all 8 bracket-only teams extracted and tracked', () => {
  const fx = loadFixture('winter-smash-15g');
  const plays = fx.allDaysPlays[0].plays;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const poolTeams = plays.filter((p: any) => p.PlayType === 0).flatMap((p: any) => p.Teams || []);
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const powerBracket = plays.find((p: any) => p.PlayType === 1 && p.FullName === 'Power Bracket');
  assert.ok(powerBracket, 'fixture must contain Power Bracket');

  const bracketTeams = extractBracketTeams(powerBracket);
  assert.equal(poolTeams.length, 9, '3 pools of 3 teams = 9 pool teams');
  assert.equal(bracketTeams.length, 8, '8 teams start directly in Power Bracket');
  assert.ok(bracketTeams.some(t => t.TeamCode === 'g15ctxjr1ls' && t.TeamName === 'CTX Juniors 15 Mizuno'));
  assert.ok(bracketTeams.some(t => t.TeamCode === 'g15roots4ls' && t.TeamName === 'Roots 15-4 Mesquite'));

  // buildActiveBracket finds Power Bracket for CTX Juniors 15 Mizuno even when current/past are empty
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const active: any = buildActiveBracket({
    current: [],
    past: [],
    allDaysPlays: fx.allDaysPlays,
    teamCode: 'g15ctxjr1ls',
    bracketFinishRanges: { 'Power Bracket': { best: 1, worst: 8 } },
  });
  assert.ok(active, 'buildActiveBracket must locate Power Bracket via fallback scan');
  assert.equal(active.bracketName, 'Power Bracket');
  assert.equal(active.populated, true);

  // Full 8-team Power Bracket renders as a center-start compass bracket:
  //   Col 0: 5th Place (M10) <- Col 1: Consolation (M7, M8) <- Col 2 (CENTER): QF (M1-M4) -> Col 3: SF (M5, M6) -> Col 4: Final (M9)
  // Remaining placement matches (M11 3rd Place, M12 7th Place) sit underneath.
  const layout = computeBracketTreeLayout(active.winnersRounds, active.placementMatches);
  assert.equal(layout.isCenterStart, true, '8-team Power Bracket should activate center-start compass layout');
  assert.equal(layout.columnHeaders.length, 5, '2 left cols + 1 center col + 2 right cols = 5 columns');
  assert.equal(layout.nodes.length, 10, '7 winners-side matches + 3 left consolation matches (M7, M8, M10)');
  assert.equal(layout.connectors.length, 12, '6 right-flowing + 6 left-flowing connectors');
  assert.equal(layout.remainingPlacementMatches.length, 2, 'only M11 (3rd) and M12 (7th) remain below');
  assert.ok(layout.initialScrollX > 0, 'initialScrollX should center on Round 1');

  // Verify exact mirror symmetry: Match 7 aligns vertically with Match 5, Match 8 with Match 6, Match 10 with Match 9
  const byName = (name: string) => layout.nodes.find(n => n.match.matchName === name)!;
  assert.equal(byName('Match 7').y, byName('Match 5').y);
  assert.equal(byName('Match 8').y, byName('Match 6').y);
  assert.equal(byName('Match 10').y, byName('Match 9').y);
  assert.ok(byName('Match 7').x < byName('Match 1').x && byName('Match 5').x > byName('Match 1').x);
});

test('AES 2-set split matches: classified as tie/split (never loss) with point-ratio tiebreaker', () => {
  // Exact AES live shape from Winter Smash 2026 15 Girls Pool 1 (CTX Juniors 15 Silver vs Aus Velocity 158 Jade)
  const splitCurrent = [
    {
      Play: { Type: 0, FullName: 'Pool 1' },
      PlayType: 0,
      Matches: [
        {
          MatchId: -50123,
          MatchFullName: 'Match 1',
          FirstTeamId: 216724,
          FirstTeamName: 'CTX Juniors 15 Silver',
          FirstTeamWon: false,
          SecondTeamId: 243869,
          SecondTeamName: 'Aus Velocity 158 Jade',
          SecondTeamWon: false,
          HasScores: true,
          TypeOfOutcome: 3,
          Sets: [
            { FirstTeamScore: 25, SecondTeamScore: 13, ScoreText: '25-13', IsDecidingSet: false },
            { FirstTeamScore: 20, SecondTeamScore: 25, ScoreText: '20-25', IsDecidingSet: false },
          ],
          WorkTeamText: 'Sweet Digs 15U (LS)',
          Court: { Name: 'CTX Fieldhouse 3' },
          ScheduledStartDateTime: '2026-12-19T07:30:00',
        },
        {
          // Partial / in-progress match with 1 set posted and no winner declared yet
          MatchId: -50124,
          MatchFullName: 'Match 2',
          FirstTeamId: 216724,
          FirstTeamName: 'CTX Juniors 15 Silver',
          FirstTeamWon: false,
          SecondTeamId: 222577,
          SecondTeamName: 'Sweet Digs 15U',
          SecondTeamWon: false,
          HasScores: true,
          TypeOfOutcome: 0,
          Sets: [
            { FirstTeamScore: 25, SecondTeamScore: 18, ScoreText: '25-18', IsDecidingSet: false },
            { FirstTeamScore: null, SecondTeamScore: null, ScoreText: '', IsDecidingSet: false },
          ],
          WorkTeamText: 'Aus Velocity 158 Jade (LS)',
          Court: { Name: 'CTX Fieldhouse 3' },
          ScheduledStartDateTime: '2026-12-19T11:30:00',
        },
      ],
    },
  ];

  // From team 1's perspective (CTX Juniors 15 Silver)
  const matchesTeam1 = buildMatches([], splitCurrent, '216724');
  assert.equal(matchesTeam1[0].hasScores, true);
  assert.equal(matchesTeam1[0].outcome, 'tie');
  assert.equal(matchesTeam1[0].weWon, null, 'split match must not set weWon = false');
  assert.deepEqual(matchesTeam1[0].sets, [{ us: 25, them: 13 }, { us: 20, them: 25 }]);
  assert.equal(matchesTeam1[1].outcome, null, 'in-progress match with no winner must not be classified as loss or tie');
  assert.equal(matchesTeam1[1].weWon, null);

  // From team 2's perspective (Aus Velocity 158 Jade)
  const matchesTeam2 = buildMatches([], splitCurrent, '243869');
  assert.equal(matchesTeam2[0].outcome, 'tie');
  assert.equal(matchesTeam2[0].weWon, null);
  assert.deepEqual(matchesTeam2[0].sets, [{ us: 13, them: 25 }, { us: 25, them: 20 }]);

  // Pool standings tiebreaker: 0-0 teams that have played sets get ranked by point ratio; unplayed 0-0 team does not
  const poolStandings = buildPoolStandings(
    [
      {
        TeamName: 'CTX Juniors 15 Silver',
        TeamCode: 'g15ctxjr4ls',
        MatchesWon: 0,
        MatchesLost: 0,
        SetsWon: 1,
        SetsLost: 1,
        MatchPercent: 0,
        SetPercent: 0.5,
        PointRatio: 45 / 38,
        FinishRank: null,
        OverallRank: null,
        FinishRankText: '',
      },
      {
        TeamName: 'Aus Velocity 158 Jade',
        TeamCode: 'g15avvbc8ls',
        MatchesWon: 0,
        MatchesLost: 0,
        SetsWon: 1,
        SetsLost: 1,
        MatchPercent: 0,
        SetPercent: 0.5,
        PointRatio: 38 / 45,
        FinishRank: null,
        OverallRank: null,
        FinishRankText: '',
      },
      {
        TeamName: 'Sweet Digs 15U',
        TeamCode: 'g15sdigs1ls',
        MatchesWon: 0,
        MatchesLost: 0,
        SetsWon: 0,
        SetsLost: 0,
        MatchPercent: 'NaN',
        SetPercent: 'NaN',
        PointRatio: 'NaN',
        FinishRank: null,
        OverallRank: null,
        FinishRankText: '',
      },
    ],
    'g15ctxjr4ls',
  );
  assert.equal(poolStandings[0].teamCode, 'g15ctxjr4ls');
  assert.match(poolStandings[0].tiebreaker || '', /point ratio \(1\.184\)/);
  assert.equal(poolStandings[1].teamCode, 'g15avvbc8ls');
  assert.match(poolStandings[1].tiebreaker || '', /point ratio \(0\.844\)/);
  assert.equal(poolStandings[2].tiebreaker, null, 'unplayed team should not show a tiebreaker');

  // Schedule chat export labels split as [Split 25-13, 20-25], never [L ...]
  const chat = formatScheduleForChat(
    {
      team: 'CTX Juniors 15 Silver',
      teamCode: 'g15ctxjr4ls',
      teamId: '216724',
      event: 'Winter Smash 2026',
      venue: 'CTX Fieldhouse',
      dates: 'Dec 19, 2026',
      division: '15 Girls',
      fetchedAt: '2026-12-19T15:16:00.000Z',
      poolName: 'Round 1 Group 1 Pool 1',
      poolCourt: 'CTX Fieldhouse 3',
      poolStandings: [],
      pools: [],
      matches: [matchesTeam1[0]],
      workAssignments: [],
      futurePaths: [],
      chainedPaths: [],
      bracketCards: [],
      projection: null,
      currentProjectedRank: 1,
      activeBracket: null,
      activeBrackets: {},
      finalStandings: [],
      totalTeams: 17,
      eventComplete: false,
    },
    '',
  );
  assert.match(chat, /\[Split 25-13, 20-25\]/);
  assert.doesNotMatch(chat, /\[L /);
});

test('Tour of Texas Warm Up shape: external Loser-of-XBrkt seeds build full tree and Gold ranks above Silver', () => {
  // Round 2 Silver Bracket listed before Round 3 Gold Bracket, with external
  // "Loser of XBrkt#..." seeds in Round 1 and internal "Loser of Match N" in Match 4.
  const silverPlay = {
    PlayType: 1,
    FullName: 'Silver Bracket',
    CompleteFullName: 'Round 2 Group 1 Silver Bracket',
    ShortName: 'Sil',
    CompleteShortName: 'Sil',
    Courts: [{ Name: 'Court 1' }],
    FutureRoundMatches: [
      { RankText: '1 - Winner of Match 3' },
      { RankText: '2 - Loser of Match 3' },
      { RankText: '3 - Winner of Match 4' },
      { RankText: '4 - Loser of Match 4' },
    ],
    Roots: [
      {
        Match: {
          MatchId: -50529,
          FullName: 'Match 3',
          FirstTeamText: 'Winner of Match 1',
          SecondTeamText: 'Winner of Match 2',
          ScheduledStartDateTime: '2027-01-03T12:00:00',
          HasScores: false,
          Sets: [],
        },
        TopSource: {
          Match: {
            MatchId: -50530,
            FullName: 'Match 1',
            FirstTeamText: '3rd-P1',
            SecondTeamText: 'Loser of XBrkt#3M1',
            ScheduledStartDateTime: '2027-01-03T09:00:00',
            HasScores: false,
            Sets: [],
          },
          TopSource: null,
          BottomSource: null,
        },
        BottomSource: {
          Match: {
            MatchId: -50531,
            FullName: 'Match 2',
            FirstTeamText: '4th-P1',
            SecondTeamText: 'Loser of XBrkt#2M1',
            ScheduledStartDateTime: '2027-01-03T09:00:00',
            HasScores: false,
            Sets: [],
          },
          TopSource: null,
          BottomSource: null,
        },
      },
      {
        Match: {
          MatchId: -50532,
          FullName: 'Match 4',
          FirstTeamText: 'Loser of Match 2',
          SecondTeamText: 'Loser of Match 1',
          ScheduledStartDateTime: '2027-01-03T12:00:00',
          HasScores: false,
          Sets: [],
        },
        TopSource: null,
        BottomSource: null,
      },
    ],
  };

  const goldPlay = {
    PlayType: 1,
    FullName: 'Gold Bracket',
    CompleteFullName: 'Round 3 Group 1 Gold Bracket',
    ShortName: 'Gold',
    CompleteShortName: 'Gold',
    Courts: [{ Name: 'Court 1' }],
    FutureRoundMatches: [
      { RankText: '1 - Winner of Match 1' },
      { RankText: '2 - Loser of Match 1' },
    ],
    Roots: [
      {
        Match: {
          MatchId: -50539,
          FullName: 'Match 1',
          FirstTeamText: '1st-ChP1',
          SecondTeamText: '1st-ChP2',
          ScheduledStartDateTime: '2027-01-03T13:00:00',
          HasScores: false,
          Sets: [],
        },
        TopSource: null,
        BottomSource: null,
      },
    ],
  };

  const challengePlay = {
    PlayType: 1,
    FullName: 'Challenge Bracket #1',
    CompleteFullName: 'Round 2 Group 1 Challenge Bracket #1',
    ShortName: 'R2G1ChBrkt#1',
    CompleteShortName: 'R2G1ChBrkt#1',
    Courts: [],
    FutureRoundMatches: [{ RankText: '1 - TBD' }, { RankText: '2 - TBD' }],
    Roots: [],
  };

  const { bracketFinishRanges } = buildFinishRanges([challengePlay, silverPlay, goldPlay]);
  assert.deepEqual(bracketFinishRanges['Gold Bracket'], { best: 1, worst: 2 });
  assert.deepEqual(bracketFinishRanges['Silver Bracket'], { best: 3, worst: 6 });
  assert.equal(bracketFinishRanges['Challenge Bracket #1'], undefined, 'same-day Challenge stepping-stone should not claim overall finish ranks');

  const views = buildAllBracketViews({
    brackets: [{ play: silverPlay }, { play: goldPlay }],
    teamCode: 'G15AUSEL1LS',
    bracketFinishRanges,
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
  }) as Record<string, any>;

  const silver = views['Silver Bracket'];
  assert.equal(silver.winnersRounds.length, 2, 'Silver Bracket must build Semifinals -> Championship tree even with Loser of XBrkt# seeds');
  assert.equal(silver.winnersRounds[0].matches.length, 2);
  assert.equal(silver.winnersRounds[1].matches.length, 1);
  assert.equal(silver.placementMatches.length, 1, 'Only internal 3rd-place Match 4 is a placement match');

  const layout = computeBracketTreeLayout(silver.winnersRounds, silver.placementMatches);
  assert.equal(layout.nodes.length, 3);
  assert.equal(layout.connectors.length, 2);

  // Round 2 Challenge Pools feed directly into Gold Bracket (1st-ChP1 vs 1st-ChP2)
  const chPool1 = {
    PlayType: 0,
    FullName: 'Challenge Pool 1',
    CompleteFullName: 'Round 2 Group 1 Challenge Pool 1',
    ShortName: 'ChP1',
    CompleteShortName: 'ChP1',
    Courts: [{ Name: 'Court 1' }],
    Teams: [
      { TeamText: '1st-P1', TeamName: null, MatchesWon: 0, MatchesLost: 0, SetsWon: 0, SetsLost: 0 },
      { TeamText: 'Loser of XBrkt#1M1', TeamName: null, MatchesWon: 0, MatchesLost: 0, SetsWon: 0, SetsLost: 0 },
      { TeamText: 'Winner of XBrkt#3M1', TeamName: null, MatchesWon: 0, MatchesLost: 0, SetsWon: 0, SetsLost: 0 },
    ],
  };
  const chPool2 = {
    PlayType: 0,
    FullName: 'Challenge Pool 2',
    CompleteFullName: 'Round 2 Group 1 Challenge Pool 2',
    ShortName: 'ChP2',
    CompleteShortName: 'ChP2',
    Courts: [{ Name: 'Court 2' }],
    Teams: [
      { TeamText: 'Winner of XBrkt#1M1', TeamName: null, MatchesWon: 0, MatchesLost: 0, SetsWon: 0, SetsLost: 0 },
      { TeamText: 'Winner of XBrkt#2M1', TeamName: null, MatchesWon: 0, MatchesLost: 0, SetsWon: 0, SetsLost: 0 },
      { TeamText: '2nd-P1', TeamName: null, MatchesWon: 0, MatchesLost: 0, SetsWon: 0, SetsLost: 0 },
    ],
  };
  const poolViews = buildPlayoffPoolViews({
    allDaysPlays: [{ date: '2027-01-03', plays: [chPool1, chPool2, silverPlay, goldPlay] }],
    finalBrackets: [silverPlay, goldPlay],
    teamCode: 'G15AUSEL1LS',
  });
  assert.ok(poolViews['Challenge Pool 1'], 'Challenge Pool 1 should be built for Brackets view');
  assert.ok(poolViews['Challenge Pool 2'], 'Challenge Pool 2 should be built for Brackets view');

  const groups = buildUnifiedBracketGroups({
    bracketCards: [],
    activeBracket: null,
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    activeBrackets: { ...views, ...poolViews } as any,
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
  } as any);
  const goldGroup = groups.find(g => g.label === 'Gold');
  assert.ok(goldGroup, 'Gold group should exist');
  assert.equal(goldGroup.feederPools.length, 2, 'Gold group should include both Challenge Pools');
  assert.equal(goldGroup.trees[0].view.winnersRounds[0].matches[0].resolvedTeam1, '1st · Challenge Pool 1');
  assert.equal(goldGroup.trees[0].view.winnersRounds[0].matches[0].resolvedTeam2, '1st · Challenge Pool 2');
});

test('partial round-robin pool matches are tagged unscheduled and handled cleanly in exports', () => {
  const current = [
    {
      Play: {
        Type: 0,
        FullName: 'Pool 2',
        CompleteFullName: 'Round 1 Group 1 Pool 2',
      },
      PlayType: 0,
      Matches: [
        {
          MatchId: -50227,
          MatchFullName: 'Match 8',
          FirstTeamId: -50951,
          FirstTeamName: 'AJV 16 adidas',
          SecondTeamId: -50939,
          SecondTeamName: 'Austin Skyline 16 Royal',
          HasScores: false,
          Sets: [],
          WorkTeamText: 'No Work Team',
          Court: null,
          ScheduledStartDateTime: null,
        },
        {
          MatchId: -50229,
          MatchFullName: 'Match 10',
          FirstTeamId: -50951,
          FirstTeamName: 'AJV 16 adidas',
          SecondTeamId: -50949,
          SecondTeamName: 'Heat 16 Black',
          HasScores: false,
          Sets: [],
          WorkTeamText: 'AJV 16 Molten',
          Court: { Name: 'RRSC Ct 3B' },
          ScheduledStartDateTime: '2027-01-02T15:00:00',
        },
      ],
    },
    {
      Play: {
        Type: 1,
        FullName: 'Gold Bracket',
        CompleteFullName: 'Round 3 Group 1 Gold Bracket',
      },
      PlayType: 1,
      Matches: [
        {
          MatchId: -50999,
          MatchFullName: 'Final',
          FirstTeamId: -50951,
          FirstTeamName: 'AJV 16 adidas',
          SecondTeamId: -50939,
          SecondTeamName: 'Austin Skyline 16 Royal',
          HasScores: false,
          Sets: [],
          WorkTeamText: '',
          Court: null,
          ScheduledStartDateTime: null,
        },
      ],
    },
  ];

  const matches = buildMatches([], current, '-50951', {
    '0:Pool 2': '2027-01-02',
    '1:Gold Bracket': '2027-01-03',
  });

  const m10 = matches.find(m => m.matchName === 'Match 10')!;
  const m8 = matches.find(m => m.matchName === 'Match 8')!;
  const fin = matches.find(m => m.matchName === 'Final')!;

  assert.equal(m10.unscheduled, undefined, 'scheduled pool match is not unscheduled');
  assert.equal(m10.poolName, 'Round 1 Group 1 Pool 2');
  assert.equal(m8.unscheduled, true, 'pool pairing with no time/court/scores is tagged unscheduled');
  assert.equal(m8.poolName, 'Round 1 Group 1 Pool 2');
  assert.equal(fin.unscheduled, undefined, 'unscheduled bracket final is NOT tagged as an unscheduled pool pairing');

  const fakeData = {
    team: 'AJV 16 adidas',
    teamCode: 'G16AJVBA1LS',
    teamId: '-50951',
    event: '2027 Tour of Texas Warm Up',
    venue: 'RRSC',
    dates: 'Jan 2, 2027 - Jan 3, 2027',
    division: '16 Open',
    poolName: 'Round 1 Group 1 Pool 2',
    poolCourt: 'RRSC Ct 4A · RRSC Ct 3B',
    matches: [m10, m8],
    workAssignments: [],
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
  } as any;

  const chat = formatScheduleForChat(fakeData, 'https://tstat.netlify.app');
  assert.ok(chat.includes('3:00 PM — vs Heat 16 Black (RRSC Ct 3B)'), 'scheduled match appears in day list');
  assert.ok(chat.includes('Not scheduled in AES:\n• vs Austin Skyline 16 Royal (no time/court assigned)'), 'unscheduled pool pairing is grouped separately in chat');
  assert.ok(!chat.includes('Time TBA — vs Austin Skyline 16 Royal'), 'unscheduled pool pairing is not mixed into day timeline');

  const ics = buildScheduleIcs(fakeData, 'https://tstat.netlify.app');
  assert.ok(ics.includes('SUMMARY:AJV 16 adidas vs Heat 16 Black'), 'scheduled match is included in ICS');
  assert.ok(!ics.includes('Austin Skyline 16 Royal'), 'unscheduled pool pairing is excluded from ICS');
});
