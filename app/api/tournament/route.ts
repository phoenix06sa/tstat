import { NextResponse } from 'next/server';
import { aes, generateDateRange, fmtDate, fmtDateLong, extractBracketTeams, sameTeam, teamKey } from '@/lib/aes';
import { isOttoEvent, getOttoTournamentData } from '@/lib/otto';
import type { DayPlays, BracketEntry } from '@/lib/tournament/types';
import { buildPoolStandings } from '@/lib/tournament/standings';
import { buildMatches, buildWorkAssignments } from '@/lib/tournament/matches';
import { buildFinishRanges, buildBracketPaths, normalizePoolKey } from '@/lib/tournament/bracket-paths';
import { buildActiveBracket, buildAllBracketViews, buildPlayoffPoolViews } from '@/lib/tournament/active-bracket';
import { buildFinalStandings } from '@/lib/tournament/final-standings';

export const dynamic = 'force-dynamic';
export const maxDuration = 30;

export async function GET(req: Request) {
  const { searchParams } = new URL(req.url);
  const teamCode = searchParams.get('team');
  const event = searchParams.get('event');
  const division = searchParams.get('division');

  if (!teamCode || !event || !division) {
    return NextResponse.json({ error: 'Missing required params: team, event, division' }, { status: 400 });
  }

  if (isOttoEvent(event)) {
    try {
      const res = await getOttoTournamentData(event, division, teamCode);
      return NextResponse.json(res.body, { status: res.status });
    } catch (e) {
      return NextResponse.json({ error: String(e) }, { status: 500 });
    }
  }

  try {
    // ─── 1. Fetch event metadata ───
    const eventData = await aes(`/api/event/${event}`);
    if (!eventData) {
      return NextResponse.json({ error: 'Event not found' }, { status: 404 });
    }

    const eventName = eventData.Name || 'Tournament';
    const venue = eventData.Facility?.Name || eventData.Location || '';
    const divisionInfo = (eventData.Divisions || []).find((d: { DivisionId: number }) => String(d.DivisionId) === division);
    const divisionName = divisionInfo?.Name || 'Division';
    const eventDates = generateDateRange(eventData.StartDate, eventData.EndDate);
    const datesDisplay = eventDates.length > 0
      ? `${fmtDateLong(eventDates[0])}${eventDates.length > 1 ? ` - ${fmtDateLong(eventDates[eventDates.length - 1])}` : ''}`
      : '';

    // ─── 2. Fetch plays for ALL days ───
    const allDaysPlays: DayPlays[] = [];
    const playsResults = await Promise.all(
      eventDates.map(date => aes(`/api/event/${event}/division/${division}/plays/${date}`))
    );
    for (let i = 0; i < eventDates.length; i++) {
      if (playsResults[i] && Array.isArray(playsResults[i])) {
        allDaysPlays.push({ date: eventDates[i], plays: playsResults[i] });
      }
    }

    if (allDaysPlays.length === 0) {
      return NextResponse.json({
        error: 'Event data not available yet. The event schedule may not have been published.',
        event: eventName, venue, dates: datesDisplay, division: divisionName,
        fetchedAt: new Date().toISOString(),
        poolName: '', poolCourt: '', poolStandings: [], matches: [],
        workAssignments: [], futurePaths: [], activeBracket: null, finalStandings: [],
      }, { status: 404 });
    }

    // ─── 3. Find our team in the first pool they appear in ───
     
    // Some tournaments re-pool: the team plays in a new pool each day based
    // on the prior day's results. Collect every pool we appear in.
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const ourPools: { pool: any; day: string }[] = [];
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    let ourTeamInfo: any = null;
    // A single pool round can be listed on more than one day's plays (e.g. a
    // pool whose matches span two days). Dedup by pool identity so the same
    // pool isn't collected twice — genuine re-pool rounds keep distinct names.
    const seenPoolKeys = new Set<string>();

    for (const dayData of allDaysPlays) {
      const pools = dayData.plays.filter((p: { PlayType: number }) => p.PlayType === 0);
      for (const pool of pools) {
        const found = (pool.Teams || []).find((t: { TeamCode: string; TeamId: string | number }) => {
          return t.TeamCode?.toLowerCase() === teamCode.toLowerCase() || String(t.TeamId) === teamCode;
        });
        if (found) {
          const poolKey = pool.CompleteFullName || pool.FullName || '';
          if (!seenPoolKeys.has(poolKey)) {
            seenPoolKeys.add(poolKey);
            ourPools.push({ pool, day: dayData.date });
          }
          if (!ourTeamInfo) ourTeamInfo = found;
        }
      }
    }

    // Fallback: teams starting directly in a Round 1 bracket (e.g. Power Bracket)
    // never appear in a PlayType === 0 pool.
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    let ourStartBracket: { play: any; day: string } | null = null;
    if (!ourTeamInfo) {
      for (const dayData of allDaysPlays) {
        const brackets = dayData.plays.filter((p: { PlayType: number }) => p.PlayType === 1);
        for (const bracket of brackets) {
          const found = extractBracketTeams(bracket).find(t =>
            sameTeam(teamKey(t), teamCode) || String(t.TeamId) === teamCode,
          );
          if (found) {
            ourTeamInfo = found;
            ourStartBracket = { play: bracket, day: dayData.date };
            break;
          }
        }
        if (ourTeamInfo) break;
      }
    }

    if (!ourTeamInfo) {
      return NextResponse.json({ error: `Team ${teamCode} not found in this division` }, { status: 404 });
    }

    const ourPool = ourPools[0]?.pool || null;
    const ourPoolDay = ourPools[0]?.day || ourStartBracket?.day || '';

    const TEAM_ID = String(ourTeamInfo.TeamId);
    const TEAM_NAME = ourTeamInfo.TeamName;

    // ─── 4. Fetch team-specific schedule (+ event notes when published) ───
    const [current, work, past, rawNotes] = await Promise.all([
      aes(`/api/event/${event}/division/${division}/team/${TEAM_ID}/schedule/current`),
      aes(`/api/event/${event}/division/${division}/team/${TEAM_ID}/schedule/work`),
      aes(`/api/event/${event}/division/${division}/team/${TEAM_ID}/schedule/past`),
      eventData.HasNotes ? aes(`/api/event/${event}/notes`, 300) : Promise.resolve(null),
    ]);

    const eventNotes: { title: string; text: string }[] = Array.isArray(rawNotes)
      ? rawNotes
          .map((n: { Title?: string; Text?: string }) => {
            const title = (n?.Title || '').trim();
            let text = (n?.Text || '').replace(/\r\n/g, '\n').trim();
            if (title && text.startsWith(title)) {
              text = text.slice(title.length).trim();
            }
            return { title, text };
          })
          .filter((n: { title: string; text: string }) => n.title || n.text)
      : [];

    // ─── 5. Build all response sections ───
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const rawTeams: any[] = ourPool?.Teams || [];
    const poolStandings = rawTeams.length > 0 ? buildPoolStandings(rawTeams, teamCode) : [];

    // Map each play name to the day it occurs on — date fallback for
    // matches AES leaves unscheduled (e.g. a final that follows the semis).
    // Key by PlayType + FullName so a Saturday pool and Sunday bracket sharing
    // the same name (e.g. "Red 1") don't collide.
    const playDates: Record<string, string> = {};
    for (const dayData of allDaysPlays) {
      for (const play of dayData.plays) {
        if (!play.FullName) continue;
        const typedKey = `${play.PlayType}:${play.FullName}`;
        if (!playDates[typedKey]) playDates[typedKey] = dayData.date;
        if (!playDates[play.FullName]) playDates[play.FullName] = dayData.date;
      }
    }

    const matches = buildMatches(past, current, TEAM_ID, playDates);
    const workAssignments = buildWorkAssignments(work);

    // One standings table per pool we played in (re-pooling tournaments
    // have more than one). Join all courts assigned to the pool so multi-court
    // pools (e.g. 7-team pools split across 2 courts) show every court.
    const formatPoolCourts = (p: { Courts?: { Name?: string }[] } | null): string =>
      (p?.Courts || []).map(c => c?.Name).filter(Boolean).join(' · ');

    const pools = ourPools.map(({ pool, day }) => {
      const fullName = pool.CompleteFullName || pool.FullName;
      const shortName = pool.FullName || '';
      const poolMatches = matches.filter(m =>
        m.isPoolPlay && (
          (m.poolName && (m.poolName === fullName || m.poolName === shortName)) ||
          (!m.poolName && ourPools.length === 1)
        )
      );
      const unscheduledMatchCount = poolMatches.filter(m => m.unscheduled).length;
      const scheduledMatchCount = poolMatches.length - unscheduledMatchCount;
      return {
        poolName: fullName,
        poolCourt: formatPoolCourts(pool),
        date: fmtDate(day),
        standings: buildPoolStandings(pool.Teams || [], teamCode),
        scheduledMatchCount,
        unscheduledMatchCount,
      };
    });

    // Predictions seed from the team's LATEST pool — in re-pooling events the
    // final brackets are seeded off the last round, and pool identities are
    // matched by full round/group/pool key (CompleteFullName) to avoid
    // collisions between same-numbered pools in different rounds/groups.
    const seedPoolEntry = ourPools[ourPools.length - 1] || null;
    const seedPool = seedPoolEntry?.pool || null;
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const seedTeams: any[] = seedPool?.Teams || [];
    const poolKey = seedPool ? normalizePoolKey(seedPool.CompleteFullName || seedPool.FullName || '') : '';

    // Collect ALL brackets across all days for lookup
    const allBrackets: BracketEntry[] = [];
    for (const dayData of allDaysPlays) {
      for (const play of dayData.plays) {
        if (play.PlayType === 1) {
          allBrackets.push({ date: dayData.date, play });
        }
      }
    }

    // The brackets that decide overall finish live on the LAST day that actually
    // HAS brackets — not necessarily the last calendar day. Later event days can
    // return empty arrays once AES publishes them, which would otherwise pick an
    // empty day and zero out finish ranges (and, later, final standings).
    const finalDay = [...allDaysPlays].reverse().find(d => d.plays.some((p: { PlayType: number }) => p.PlayType === 1))
      || allDaysPlays[allDaysPlays.length - 1];
    const finalBrackets = finalDay ? finalDay.plays.filter((p: { PlayType: number }) => p.PlayType === 1) : [];
    const { bracketFinishRanges, totalTeams } = buildFinishRanges(finalBrackets);

    const { futurePaths, chainedPaths, bracketCards, projection, currentProjectedRank } = buildBracketPaths({
      allBrackets,
      allDaysPlays,
      rawTeams: seedTeams,
      teamCode,
      teamName: TEAM_NAME,
      poolKey,
      bracketFinishRanges,
    });

    const activeBracket = buildActiveBracket({ current, past, allDaysPlays, teamCode, bracketFinishRanges });
    // Scored view for every bracket (keyed by name), so non-Gold brackets
    // render the same way once their teams are slotted — plus any Round 2+
    // Challenge/Playoff pools that feed into or sit alongside final brackets.
    const activeBrackets = {
      ...buildAllBracketViews({ brackets: allBrackets, teamCode, bracketFinishRanges }),
      ...buildPlayoffPoolViews({ allDaysPlays, finalBrackets, teamCode }),
    };
    const finalStandings = buildFinalStandings(finalDay, TEAM_NAME);

    // Whether the event's last day has passed — lets the UI distinguish
    // "no scores yet" from "never played"
    const lastDate = eventDates[eventDates.length - 1];
    const eventComplete = lastDate ? new Date(`${lastDate}T23:59:59`) < new Date() : false;

    // ─── Return response ───
    return NextResponse.json({
      team: TEAM_NAME,
      teamCode,
      teamId: TEAM_ID,
      event: eventName,
      venue,
      dates: datesDisplay,
      division: divisionName,
      fetchedAt: new Date().toISOString(),
      poolName: ourPool ? (ourPool.CompleteFullName || ourPool.FullName) : (ourStartBracket?.play?.CompleteFullName || ourStartBracket?.play?.FullName || ''),
      poolCourt: ourPool ? formatPoolCourts(ourPool) : formatPoolCourts(ourStartBracket?.play || null),
      poolStandings,
      pools,
      matches,
      workAssignments,
      futurePaths,
      chainedPaths,
      bracketCards,
      projection,
      currentProjectedRank,
      activeBracket,
      activeBrackets,
      finalStandings,
      eventNotes,
      totalTeams,
      eventComplete,
      buildId: process.env.NEXT_PUBLIC_BUILD_ID || '',
      debug: {
        eventDates,
        daysWithData: allDaysPlays.map(d => d.date),
        totalBrackets: allBrackets.length,
        ourPoolDay,
      },
    });

  } catch (e) {
    return NextResponse.json({ error: String(e) }, { status: 500 });
  }
}
