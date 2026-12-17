import { NextResponse } from 'next/server';
import { aes, generateDateRange, teamKey, displayCode, extractBracketTeams } from '@/lib/aes';
import { isOttoEvent, getOttoTeams } from '@/lib/otto';

export const dynamic = 'force-dynamic';
export const maxDuration = 30;

// eslint-disable-next-line @typescript-eslint/no-explicit-any
async function tryFetchTeams(event: string, division: string, date: string): Promise<any[] | null> {
  const data = await aes(`/api/event/${event}/division/${division}/plays/${date}`, 300);
  if (!Array.isArray(data) || data.length === 0) return null;

  const pools = data.filter((p: { PlayType: number }) => p.PlayType === 0)
    .sort((a: { Order: number }, b: { Order: number }) => a.Order - b.Order);
  const brackets = data.filter((p: { PlayType: number }) => p.PlayType === 1)
    .sort((a: { Order: number }, b: { Order: number }) => a.Order - b.Order);

  const seen = new Set<string>();
  const teams = [];
  for (const pool of pools) {
    for (const t of (pool.Teams || [])) {
      // Skip unfilled placeholder slots (e.g. TeamId: null, TeamName: null, TeamText: "Seed 20")
      const key = teamKey(t);
      if (!t?.TeamName || !key || seen.has(key.toLowerCase())) continue;
      seen.add(key.toLowerCase());
      teams.push({
        teamId: String(t.TeamId),
        // Identity, not display: high school events have no TeamCode, so this
        // falls back to the id. An empty value here made every <option> in
        // setup share value="" — picking a team left the selection empty and
        // the tournament silently failed to save.
        teamCode: key,
        teamName: t.TeamName,
        displayCode: displayCode(t),
        club: t.Club?.Name || '',
        pool: pool.FullName,
        poolOrder: pool.Order,
      });
    }
  }

  // Also include teams starting directly in a bracket (e.g. Round 1 Power Bracket)
  for (const bracket of brackets) {
    for (const t of extractBracketTeams(bracket)) {
      const key = teamKey(t);
      if (!key || seen.has(key.toLowerCase())) continue;
      seen.add(key.toLowerCase());
      teams.push({
        teamId: String(t.TeamId),
        teamCode: key,
        teamName: t.TeamName,
        displayCode: displayCode(t),
        club: t.Club?.Name || '',
        pool: bracket.FullName || 'Bracket',
        poolOrder: bracket.Order ?? 999,
      });
    }
  }

  return teams.length > 0 ? teams : null;
}

export async function GET(req: Request) {
  const { searchParams } = new URL(req.url);
  const event = searchParams.get('event');
  const division = searchParams.get('division');
  const date = searchParams.get('date');

  if (!event || !division) {
    return NextResponse.json({ error: 'Missing required params: event, division' }, { status: 400 });
  }

  if (isOttoEvent(event)) {
    const res = await getOttoTeams(event, division);
    if (!res) return NextResponse.json({ error: 'Event not found' }, { status: 404 });
    return NextResponse.json(res);
  }

  // Fetch event metadata for the real tournament name and date range
  const eventInfo = await aes(`/api/event/${event}`, 300);
  const eventName = eventInfo?.Name || searchParams.get('eventName') || 'Tournament';
  const divisionName = (eventInfo?.Divisions || []).find((d: { DivisionId: number }) => String(d.DivisionId) === division)?.Name
    || searchParams.get('divisionName') || 'Division';

  // Try specific date if provided
  if (date) {
    const teams = await tryFetchTeams(event, division, date);
    if (teams) {
      return NextResponse.json({ teams, event: eventName, division: divisionName });
    }
  }

  // Try each of the event's dates until teams appear
  const eventDates = eventInfo?.StartDate && eventInfo?.EndDate
    ? generateDateRange(eventInfo.StartDate, eventInfo.EndDate)
    : [];

  for (const tryDate of eventDates) {
    const teams = await tryFetchTeams(event, division, tryDate);
    if (teams && teams.length > 0) {
      return NextResponse.json({ teams, event: eventName, division: divisionName });
    }
  }

  // No teams found on any event date
  return NextResponse.json({ teams: [], event: eventName, division: divisionName });
}
