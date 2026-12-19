// Shared client and normalizers for OTTO Event (ottoevent.ai / SportWrench).
// OTTO Event tokens are prefixed with "otto:" (e.g. "otto:c6aa1824a" or "otto:270045")
// so they coexist cleanly with AES tokens across URLs, saved tournaments, and API routes.

import { fmtDate, fmtDateLong, fmtTime, ordinal, sameTeam } from '@/lib/aes';
import { buildPoolStandings } from '@/lib/tournament/standings';

export const OTTO_PREFIX = 'otto:';
export const OTTO_GQL_URL = 'https://events.ottoevent.ai/api/esw/graphql';

export function isOttoEvent(event: string | null | undefined): boolean {
  return Boolean(event && event.toLowerCase().startsWith(OTTO_PREFIX));
}

export function stripOttoPrefix(event: string): string {
  return isOttoEvent(event) ? event.slice(OTTO_PREFIX.length) : event;
}

export function encodeOttoEvent(id: string | number): string {
  const s = String(id).trim();
  return isOttoEvent(s) ? s : `${OTTO_PREFIX}${s}`;
}

// ─── GraphQL Client ───

export async function ottoGql<T = Record<string, unknown>>(
  query: string,
  variables: Record<string, unknown> = {},
  refEsw = '',
): Promise<T | null> {
  try {
    const res = await fetch(OTTO_GQL_URL, {
      method: 'POST',
      headers: {
        accept: 'application/json',
        'content-type': 'application/json',
        origin: 'https://events.ottoevent.ai',
        referer: refEsw ? `https://events.ottoevent.ai/event/${refEsw}` : 'https://events.ottoevent.ai/',
        'user-agent': 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36',
      },
      body: JSON.stringify({ query, variables }),
      cache: 'no-store',
    });
    if (!res.ok) return null;
    const json = await res.json();
    if (!json || !json.data) return null;
    return json.data as T;
  } catch {
    return null;
  }
}

// ─── Timestamp, Date, and HTML Helpers ───

// OTTO Event encodes venue-local wall-clock time as UTC epoch timestamps
// (e.g. 1797152400 -> 2026-12-13T09:00:00Z means 9:00 AM local time at the venue).
// Extracting the UTC components gives the floating local ISO string ("YYYY-MM-DDTHH:MM:SS")
// that our fmtTime() and fmtDate() helpers expect.
export function ottoTsToLocalIso(val: number | string | null | undefined): string {
  if (val === null || val === undefined || val === '' || val === 0 || val === '0') return '';
  const n = typeof val === 'string' ? Number(val) : val;
  if (!Number.isFinite(n) || n <= 0) return '';
  const ms = n > 1e12 ? n : n * 1000;
  const d = new Date(ms);
  if (Number.isNaN(d.getTime())) return '';
  return d.toISOString().slice(0, 19);
}

export function ottoTsToDate(val: number | string | null | undefined): string {
  const iso = ottoTsToLocalIso(val);
  return iso ? iso.slice(0, 10) : '';
}

function addDays(ymd: string, delta: number): string {
  const d = new Date(`${ymd}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + delta);
  return d.toISOString().slice(0, 10);
}

export function stripHtmlToText(html: string | null | undefined): string {
  if (!html) return '';
  return html
    .replace(/<\s*br\s*\/?>/gi, '\n')
    .replace(/<\/(p|div|li|h[1-6]|tr)>/gi, '\n')
    .replace(/<li[^>]*>/gi, '• ')
    .replace(/<[^>]+>/g, '')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&#x27;/gi, "'")
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

export function parseOttoEventNotes(html: string | null | undefined): { title: string; text: string }[] {
  const text = stripHtmlToText(html);
  if (!text) return [];
  return [{ title: 'Event Notes', text }];
}

function naturalCompare(a: string, b: string): number {
  return a.localeCompare(b, undefined, { numeric: true, sensitivity: 'base' });
}

function hashStringToInt(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return Math.abs(h >>> 0);
}

function ottoTeamKey(teamCode?: string | null, teamId?: string | number | null): string {
  if (teamCode) return String(teamCode);
  if (teamId !== null && teamId !== undefined && String(teamId) !== '0') return String(teamId);
  return '';
}

function parseSetScore(s: string | null | undefined): [number, number] | null {
  if (!s) return null;
  const m = String(s).trim().match(/^(\d+)\s*-\s*(\d+)$/);
  if (!m) return null;
  return [Number(m[1]), Number(m[2])];
}

function formatPoolFullName(displayName: string, name: string): string {
  const dn = (displayName || '').trim();
  const n = (name || '').trim();
  const roundMatch = dn.match(/^R(\d+)/i);
  const roundPrefix = roundMatch ? `Round ${roundMatch[1]} ` : '';
  if (!n) return dn || 'Pool';
  if (/^round\s+\d+/i.test(n)) return n;
  const label = /\bpool\b/i.test(n) ? n : `${n} Pool`;
  return `${roundPrefix}${label}`.trim();
}

function formatBracketName(displayName: string, name: string): string {
  const n = (name || '').trim();
  const dn = (displayName || '').trim();
  if (n) {
    if (/bracket/i.test(n)) return n;
    return `${n} Bracket`;
  }
  return dn || 'Bracket';
}

function tierSortPriority(name: string): number {
  const n = name.toLowerCase();
  if (n.includes('gold') || n.includes('champ') || n.includes('open') || n.includes('power')) return 1;
  if (n.includes('silver')) return 2;
  if (n.includes('bronze')) return 3;
  if (n.includes('copper') || n.includes('flight 1')) return 4;
  if (n.includes('flight 2')) return 5;
  if (n.includes('flight 3')) return 6;
  const m = n.match(/flight\s*(\d+)/);
  if (m) return 3 + Number(m[1]);
  return 50;
}

// ─── GraphQL Queries ───

const Q_PAGINATED_EVENTS = `
query PaginatedEvents($page: Float!, $pageSize: Float!, $search: String, $asc: Boolean) {
  paginatedEvents(page: $page, pageSize: $pageSize, search: $search, asc: $asc) {
    items {
      event_id
      long_name
      city
      state
      date_start
      schedule_published
    }
  }
}`;

const Q_EVENT_ESW = `
query EventEsw($eswId: ID!) {
  eventEsw(id: $eswId) {
    event_id
    esw_id
    long_name
    address
    city
    state
    location
    timezone
    event_notes
    date_start
    date_end
    schedule_published
    locations(limit: 1) {
      location_name
      name
      address
      city
      state
      zip
    }
  }
}`;

const Q_EVENT_OVERVIEW = `
query EventOverview($eswId: ID!, $withSchedule: Boolean = true) {
  event(id: $eswId) {
    id
    long_name
    city
    state
    days
    event_notes
    address
    schedule_published
    locations {
      location_name
    }
  }
  divisions(eventKey: $eswId) @include(if: $withSchedule) {
    division_id
    name
    teams_count
    short_name
  }
}`;

const Q_DIVISION_STANDING = `
query DivisionTeamsStanding($eswId: ID!, $divisionId: ID!) {
  divisionTeamsStanding(eventKey: $eswId, divisionId: $divisionId) {
    team_id
    team_name
    team_code
    division_standing {
      matches_won
      matches_lost
      sets_won
      sets_lost
      sets_pct
      points_ratio
      rank
      seed
      heading
      heading_priority
    }
  }
}`;

const Q_DIVISION_POOL_BRACKETS = `
query DivisionPoolBrackets($eswId: ID!, $divisionId: ID!) {
  divisionPoolBrackets(eventKey: $eswId, divisionId: $divisionId) {
    __typename
    ... on Pool {
      is_pool
      uuid
      round_id
      sort_priority
      short_name
      display_name
      date_start
      name
      external {
        courts_short_info {
          uuid
          short_name
        }
      }
      pb_stats {
        team_id
        name
        rank
        sets_pct
        sets_won
        sets_lost
        points_won
        points_lost
        matches_pct
        matches_won
        matches_lost
        points_ratio
      }
      pb_finishes {
        team_name
        team_id
        next_match {
          court
          match_id
          week_day
          secs_start
          display_name
          start_time_string
          external {
            pool_bracket_info {
              is_pool
              uuid
            }
          }
        }
        next_ref {
          court
          match_id
          week_day
          secs_start
          display_name
          start_time_string
          external {
            pool_bracket_info {
              is_pool
              uuid
            }
          }
        }
      }
      teams {
        team_id
        team_name
        team_code
      }
      matches {
        team_id
        opponent_id
        ref_team_id
        match_id
        match_name
        match_number
        secs_start
        secs_end
        secs_finished
        court_id
        source {
          team { id name type seed }
          opponent { id name type seed }
          ref { id name type seed }
        }
        results {
          sets
          winner_team {
            scores
            roster_team_id
          }
        }
      }
    }
    ... on Bracket {
      is_pool
      uuid
      round_id
      sort_priority
      short_name
      display_name
      date_start
      name
      external {
        courts_short_info {
          uuid
          short_name
        }
      }
    }
  }
}`;

const Q_BRACKET = `
query Bracket($id: ID!, $poolId: String!) {
  bracket(id: $id, poolId: $poolId) {
    display_name
    division_name
    pool {
      flow_chart
    }
    matches {
      team1_roster_id
      team2_roster_id
      team1_name
      team2_name
      match_number
      date_start
      court_name
      ref_name
      source {
        ref { id name seed }
        team1 { id name seed }
        team2 { id name seed }
      }
      results {
        set1
        set2
        set3
        winner
        team1 { sets_won sets_lost points_won points_lost scores roster_team_id }
        team2 { sets_won sets_lost points_won points_lost scores roster_team_id }
      }
    }
  }
}`;

const Q_COURTS = `
query Courts($eswId: ID!) {
  courts(eventKey: $eswId) {
    uuid
    name
    short_name
  }
}`;

const Q_RANGE_MATCHES = `
query RangeMatches($eswId: ID!, $after: String!, $before: String!) {
  dayRangeMatches(eventKey: $eswId, after: $after, before: $before) {
    items {
      team_id
      opponent_id
      ref_team_id
      match_id
      court_id
      match_name
      division_id
      division_name
      secs_start
      secs_end
      secs_finished
      results {
        sets
        winner_team {
          scores
          roster_team_id
        }
      }
      external {
        team_display_name
        opponent_display_name
        ref_team_display_name
        pool_bracket_info {
          is_pool
          uuid
        }
      }
    }
  }
}`;

// ─── Raw Otto Types (for pure builders + offline fixtures) ───

export interface OttoEventEsw {
  event_id: string;
  esw_id: string;
  long_name: string;
  address?: string | null;
  city?: string | null;
  state?: string | null;
  location?: string | null;
  event_notes?: string | null;
  date_start?: number | string | null;
  date_end?: number | string | null;
  schedule_published?: boolean | null;
  locations?: { location_name?: string | null; name?: string | null }[] | null;
}

export interface OttoDivision {
  division_id: string | number;
  name: string;
  teams_count?: number | null;
  short_name?: string | null;
}

export interface OttoTeamStanding {
  team_id: string;
  team_name: string;
  team_code?: string | null;
  division_standing?: {
    matches_won?: number | null;
    matches_lost?: number | null;
    sets_won?: number | null;
    sets_lost?: number | null;
    sets_pct?: number | null;
    points_ratio?: number | null;
    rank?: number | null;
    seed?: number | null;
    heading?: string | null;
    heading_priority?: number | null;
  } | null;
}

export interface OttoPbStat {
  team_id: string;
  name: string;
  rank: number;
  sets_pct: number;
  sets_won: number;
  sets_lost: number;
  points_won: number;
  points_lost: number;
  matches_pct: number;
  matches_won: number;
  matches_lost: number;
  points_ratio: number;
}

export interface OttoPbFinishNext {
  court?: string | null;
  match_id?: string | null;
  week_day?: string | null;
  secs_start?: number | null;
  display_name?: string | null;
  start_time_string?: string | null;
  external?: {
    pool_bracket_info?: {
      is_pool?: number | null;
      uuid?: string | null;
    } | null;
  } | null;
}

export interface OttoPbFinish {
  team_name?: string | null;
  team_id?: number | string | null;
  next_match?: OttoPbFinishNext | null;
  next_ref?: OttoPbFinishNext | null;
}

export interface OttoPoolMatch {
  team_id?: string | null;
  opponent_id?: string | null;
  ref_team_id?: string | null;
  match_id: string;
  match_name?: string | null;
  match_number?: number | null;
  secs_start?: number | null;
  secs_end?: number | null;
  secs_finished?: number | null;
  court_id?: string | null;
  source?: {
    team?: { id?: string; name?: string; type?: number; seed?: number } | null;
    opponent?: { id?: string; name?: string; type?: number; seed?: number } | null;
    ref?: { id?: string; name?: string; type?: number; seed?: number } | null;
  } | null;
  results?: {
    sets?: string[] | null;
    winner_team?: { scores?: string | null; roster_team_id?: string | null } | null;
  } | null;
}

export interface OttoPool {
  __typename: 'Pool';
  is_pool?: number;
  uuid: string;
  round_id?: string;
  sort_priority?: number;
  short_name?: string;
  display_name: string;
  date_start?: number | null;
  name: string;
  external?: { courts_short_info?: { uuid: string; short_name: string }[] | null } | null;
  pb_stats?: OttoPbStat[] | null;
  pb_finishes?: OttoPbFinish[] | null;
  teams?: { team_id: string; team_name: string; team_code?: string | null }[] | null;
  matches?: OttoPoolMatch[] | null;
}

export interface OttoBracketSummary {
  __typename: 'Bracket';
  is_pool?: number;
  uuid: string;
  round_id?: string;
  sort_priority?: number;
  short_name?: string;
  display_name: string;
  date_start?: number | null;
  name: string;
  external?: { courts_short_info?: { uuid: string; short_name: string }[] | null } | null;
}

export interface OttoBracketMatch {
  team1_roster_id?: number | null;
  team2_roster_id?: number | null;
  team1_name?: string | null;
  team2_name?: string | null;
  match_number: number;
  date_start?: number | null;
  court_name?: string | null;
  ref_name?: string | null;
  source?: {
    ref?: { id?: string; name?: string; seed?: number } | null;
    team1?: { id?: string; name?: string; seed?: number } | null;
    team2?: { id?: string; name?: string; seed?: number } | null;
  } | null;
  results?: {
    set1?: string | null;
    set2?: string | null;
    set3?: string | null;
    winner?: string | null;
    team1?: { roster_team_id?: number | null; scores?: string | null } | null;
    team2?: { roster_team_id?: number | null; scores?: string | null } | null;
  } | null;
}

export interface OttoBracketDetail {
  display_name?: string | null;
  division_name?: string | null;
  matches?: OttoBracketMatch[] | null;
}

export interface OttoCourt {
  uuid: string;
  name: string;
  short_name?: string | null;
}

export interface OttoRangeMatch {
  team_id?: string | null;
  opponent_id?: string | null;
  ref_team_id?: string | null;
  match_id: string;
  court_id?: string | null;
  match_name?: string | null;
  division_id?: string | null;
  division_name?: string | null;
  secs_start?: number | null;
  secs_end?: number | null;
  secs_finished?: number | null;
  results?: {
    sets?: string[] | null;
    winner_team?: { scores?: string | null; roster_team_id?: string | null } | null;
  } | null;
  external?: {
    team_display_name?: string | null;
    opponent_display_name?: string | null;
    ref_team_display_name?: string | null;
    pool_bracket_info?: { is_pool?: number | null; uuid?: string | null } | null;
  } | null;
}

export interface OttoTournamentRawBundle {
  eventEsw: OttoEventEsw;
  days: string[];
  divisionName: string;
  standings: OttoTeamStanding[];
  poolBrackets: (OttoPool | OttoBracketSummary)[];
  bracketsByUuid: Record<string, OttoBracketDetail>;
  courts: OttoCourt[];
}

// ─── Search & Event Discovery ───

export async function searchOttoEvents(q: string) {
  const data = await ottoGql<{
    paginatedEvents?: {
      items?: {
        event_id: string;
        long_name: string;
        city?: string | null;
        state?: string | null;
        date_start?: string | number | null;
        schedule_published?: boolean | null;
      }[];
    };
  }>(Q_PAGINATED_EVENTS, { page: 1, pageSize: 20, search: q, asc: false });

  const items = data?.paginatedEvents?.items || [];
  const now = Date.now();
  return items.map(e => {
    const startIso = ottoTsToDate(e.date_start);
    const ms = e.date_start ? Number(e.date_start) : 0;
    const isPast = ms > 0 ? ms < now - 3 * 86400_000 : false;
    return {
      eventId: encodeOttoEvent(e.event_id),
      numericId: /^\d+$/.test(String(e.event_id)) ? Number(e.event_id) : 0,
      name: e.long_name || 'OTTO Event',
      startDate: startIso,
      endDate: startIso,
      location: [e.city, e.state].filter(Boolean).join(', '),
      isPast,
      source: 'otto' as const,
    };
  });
}

async function resolveOttoMeta(rawEvent: string): Promise<{
  eswId: string;
  eventEsw: OttoEventEsw;
  days: string[];
  divisions: OttoDivision[];
} | null> {
  const rawId = stripOttoPrefix(rawEvent);
  const eswData = await ottoGql<{ eventEsw?: OttoEventEsw | null }>(Q_EVENT_ESW, { eswId: rawId }, rawId);
  const eventEsw = eswData?.eventEsw;
  if (!eventEsw) return null;

  const eswId = eventEsw.esw_id || rawId;
  const overviewData = await ottoGql<{
    event?: { days?: string[] | null } | null;
    divisions?: OttoDivision[] | null;
  }>(Q_EVENT_OVERVIEW, { eswId, withSchedule: true }, eswId);

  const days = overviewData?.event?.days || [];
  const divisions = overviewData?.divisions || [];
  return { eswId, eventEsw, days, divisions };
}

export async function getOttoEventInfo(rawEvent: string, division?: string | null) {
  const meta = await resolveOttoMeta(rawEvent);
  if (!meta) return null;

  const divisions = meta.divisions.map(d => ({
    id: String(d.division_id),
    name: d.name,
  }));
  const divisionName = division
    ? divisions.find(d => d.id === division)?.name || ''
    : '';

  return {
    name: meta.eventEsw.long_name || '',
    division: divisionName,
    divisions,
    canonicalEventId: encodeOttoEvent(meta.eswId),
  };
}

export async function getOttoTeams(rawEvent: string, divisionId: string) {
  const meta = await resolveOttoMeta(rawEvent);
  if (!meta) return null;

  const eventName = meta.eventEsw.long_name || 'Tournament';
  const divisionName = meta.divisions.find(d => String(d.division_id) === divisionId)?.name || 'Division';

  const [standData, pbData] = await Promise.all([
    ottoGql<{ divisionTeamsStanding?: OttoTeamStanding[] | null }>(
      Q_DIVISION_STANDING,
      { eswId: meta.eswId, divisionId },
      meta.eswId,
    ),
    ottoGql<{ divisionPoolBrackets?: (OttoPool | OttoBracketSummary)[] | null }>(
      Q_DIVISION_POOL_BRACKETS,
      { eswId: meta.eswId, divisionId },
      meta.eswId,
    ),
  ]);

  // Map team_id -> Round-1 pool name for display in Setup
  const poolByTeamId = new Map<string, { name: string; order: number }>();
  const pools = (pbData?.divisionPoolBrackets || []).filter((x): x is OttoPool => x.__typename === 'Pool');
  pools.sort((a, b) => (a.date_start || 0) - (b.date_start || 0) || (a.sort_priority ?? 999) - (b.sort_priority ?? 999));
  for (const p of pools) {
    const pName = formatPoolFullName(p.display_name, p.name);
    for (const t of (p.teams || [])) {
      if (t.team_id && !poolByTeamId.has(String(t.team_id))) {
        poolByTeamId.set(String(t.team_id), { name: pName, order: p.sort_priority ?? 999 });
      }
    }
  }

  const standings = standData?.divisionTeamsStanding || [];
  const seen = new Set<string>();
  const teams: {
    teamId: string; teamCode: string; teamName: string; displayCode: string;
    club: string; pool: string; poolOrder: number;
  }[] = [];

  for (const s of standings) {
    const key = ottoTeamKey(s.team_code, s.team_id);
    if (!s.team_name || !key || seen.has(key)) continue;
    seen.add(key);
    const pInfo = poolByTeamId.get(String(s.team_id));
    teams.push({
      teamId: String(s.team_id),
      teamCode: key,
      teamName: s.team_name,
      displayCode: s.team_code || '',
      club: '',
      pool: pInfo?.name || '',
      poolOrder: pInfo?.order ?? 999,
    });
  }

  // Fallback if standings returned empty but pools have teams
  if (teams.length === 0) {
    for (const p of pools) {
      const pName = formatPoolFullName(p.display_name, p.name);
      for (const t of (p.teams || [])) {
        const key = ottoTeamKey(t.team_code, t.team_id);
        if (!t.team_name || !key || seen.has(key)) continue;
        seen.add(key);
        teams.push({
          teamId: String(t.team_id),
          teamCode: key,
          teamName: t.team_name,
          displayCode: t.team_code || '',
          club: '',
          pool: pName,
          poolOrder: p.sort_priority ?? 999,
        });
      }
    }
  }

  teams.sort((a, b) => a.poolOrder - b.poolOrder || naturalCompare(a.teamName, b.teamName));
  return { teams, event: eventName, division: divisionName };
}

export async function getOttoAllEventTeams(rawEvent: string) {
  const meta = await resolveOttoMeta(rawEvent);
  if (!meta) return null;

  const eventName = meta.eventEsw.long_name || 'Tournament';
  const divs = meta.divisions;

  // Fetch division standings in chunks of 12 so we stay polite to upstream
  const results: {
    teamId: string; teamName: string; teamCode: string; displayCode: string;
    club: string; pool: string; divisionId: string; divisionName: string;
  }[] = [];

  for (let i = 0; i < divs.length; i += 12) {
    const batch = divs.slice(i, i + 12);
    const batchData = await Promise.all(
      batch.map(async d => {
        const did = String(d.division_id);
        const st = await ottoGql<{ divisionTeamsStanding?: OttoTeamStanding[] | null }>(
          Q_DIVISION_STANDING,
          { eswId: meta.eswId, divisionId: did },
          meta.eswId,
        );
        return (st?.divisionTeamsStanding || [])
          .filter(t => t.team_name && ottoTeamKey(t.team_code, t.team_id))
          .map(t => ({
            teamId: String(t.team_id),
            teamName: t.team_name,
            teamCode: ottoTeamKey(t.team_code, t.team_id),
            displayCode: t.team_code || '',
            club: '',
            pool: '',
            divisionId: did,
            divisionName: d.name,
          }));
      }),
    );
    results.push(...batchData.flat());
  }

  return {
    event: eventName,
    teams: results,
    divisionCount: divs.length,
  };
}

// ─── Pure Normalizers (Offline-Testable) ───

function mapPoolStatsToAesTeams(
  pool: OttoPool,
  teamById: Map<string, OttoTeamStanding>,
) {
  const stats = pool.pb_stats || [];
  const poolTeamsById = new Map((pool.teams || []).map(t => [String(t.team_id), t]));

  return stats.map(s => {
    const tid = String(s.team_id || '');
    const st = tid && tid !== '0' ? teamById.get(tid) : undefined;
    const pt = tid && tid !== '0' ? poolTeamsById.get(tid) : undefined;
    const code = st?.team_code || pt?.team_code || '';
    const matchesPlayed = (s.matches_won || 0) + (s.matches_lost || 0);
    const setsPlayed = (s.sets_won || 0) + (s.sets_lost || 0);
    const setPercent = setsPlayed > 0
      ? (s.sets_won / setsPlayed)
      : (s.sets_pct > 0 ? s.sets_pct / 100 : null);
    const pointRatio = (s.points_lost || 0) > 0
      ? (s.points_won / s.points_lost)
      : (s.points_ratio > 0 ? s.points_ratio : null);
    const matchPct = matchesPlayed > 0
      ? `${Math.round((s.matches_won / matchesPlayed) * 100)}%`
      : '0%';

    return {
      TeamId: tid && tid !== '0' ? tid : null,
      TeamName: st?.team_name || pt?.team_name || s.name || 'TBD',
      TeamText: s.name || 'TBD',
      TeamCode: code,
      MatchesWon: s.matches_won || 0,
      MatchesLost: s.matches_lost || 0,
      SetsWon: s.sets_won || 0,
      SetsLost: s.sets_lost || 0,
      MatchPercent: matchPct,
      SetPercent: setPercent,
      PointRatio: pointRatio,
      FinishRank: s.rank > 0 ? s.rank : null,
      OverallRank: st?.division_standing?.rank && st.division_standing.rank > 0 ? st.division_standing.rank : null,
      FinishRankText: s.rank > 0 ? ordinal(s.rank) : '',
    };
  });
}

function roundLabelFromDistance(distFromFinal: number, totalWinnersRounds: number): string {
  if (distFromFinal === 0) return 'Final';
  if (distFromFinal === 1) return 'Semifinals';
  if (distFromFinal === 2) return 'Quarterfinals';
  if (distFromFinal === 3) return 'Round of 16';
  return `Round ${Math.max(1, totalWinnersRounds - distFromFinal)}`;
}

interface ParsedBracketView {
  bracketName: string;
  completeName: string;
  uuid: string;
  date: string;
  startTime: string;
  courts: string[];
  teamCount: number;
  populated: boolean;
  hasOurTeam: boolean;
  bracketRounds: {
    label: string;
    matches: {
      matchName: string; team1: string; team2: string; court: string;
      time: string; isPlacement: boolean; hasUs: boolean;
    }[];
  }[];
  activeView: {
    bracketName: string;
    completeName: string;
    shortKey?: string;
    courts: string[];
    winnersRounds: {
      label: string;
      isChampPath: boolean;
      matches: {
        matchId: number; matchName: string; time: string; court: string;
        team1: string; team2: string; team1code: string; team2code: string;
        resolvedTeam1: string; resolvedTeam2: string;
        hasUs: boolean; hasScores: boolean; team1Won: boolean; team2Won: boolean;
        weWon: boolean | null; sets: { us: number | null; them: number | null; s1?: number | null; s2?: number | null }[];
        depth: number; isWinnersSide: boolean;
        topSourceId?: number | null; bottomSourceId?: number | null; source1?: string; source2?: string; workTeam?: string;
      }[];
    }[];
    placementMatches: {
      matchId: number; matchName: string; time: string; court: string;
      team1: string; team2: string; team1code: string; team2code: string;
      resolvedTeam1: string; resolvedTeam2: string;
      hasUs: boolean; hasScores: boolean; team1Won: boolean; team2Won: boolean;
      weWon: boolean | null; sets: { us: number | null; them: number | null; s1?: number | null; s2?: number | null }[];
      depth: number; isWinnersSide: boolean;
      topSourceId?: number | null; bottomSourceId?: number | null; source1?: string; source2?: string; workTeam?: string;
    }[];
    totalMatches: number;
    startTime: string;
    populated: boolean;
    finishRange: { best: string; worst: string; note: string } | null;
  };
  sourceRefs: Set<string>;
}

function parseOttoBracket(
  summary: OttoBracketSummary,
  detail: OttoBracketDetail | undefined,
  teamById: Map<string, OttoTeamStanding>,
  ourTeamId: string,
  ourTeamCode: string,
  ourPoolDisplayNames: Set<string>,
  finishRangeObj: { best: number; worst: number } | null,
  totalTeams: number,
): ParsedBracketView {
  const bracketName = formatBracketName(summary.display_name, summary.name);
  const completeName = detail?.display_name || bracketName;
  const rawMatches = [...(detail?.matches || [])].sort((a, b) => a.match_number - b.match_number);

  const byNum = new Map<number, OttoBracketMatch>();
  for (const m of rawMatches) byNum.set(m.match_number, m);

  const parseRef = (txt?: string | null): { kind: 'winner' | 'loser'; matchNum: number } | null => {
    if (!txt) return null;
    const mm = txt.match(/^(Winner|Loser)\s+of\s+Match\s+(\d+)/i);
    if (!mm) return null;
    return { kind: mm[1].toLowerCase() as 'winner' | 'loser', matchNum: Number(mm[2]) };
  };

  // Determine placement vs winners-side recursively
  const memoPlacement = new Map<number, boolean>();
  const isPlacementMatch = (num: number, stack = new Set<number>()): boolean => {
    if (memoPlacement.has(num)) return memoPlacement.get(num)!;
    if (stack.has(num)) return false;
    stack.add(num);
    const m = byNum.get(num);
    if (!m) return false;
    const s1 = m.source?.team1?.name || m.team1_name || '';
    const s2 = m.source?.team2?.name || m.team2_name || '';
    const r1 = parseRef(s1);
    const r2 = parseRef(s2);
    const res = (r1?.kind === 'loser' || r2?.kind === 'loser')
      || (r1 ? isPlacementMatch(r1.matchNum, stack) : false)
      || (r2 ? isPlacementMatch(r2.matchNum, stack) : false);
    memoPlacement.set(num, res);
    return res;
  };

  // Compute winners-side depth (0 = first round, max = Final)
  const memoDepth = new Map<number, number>();
  const getDepth = (num: number, stack = new Set<number>()): number => {
    if (memoDepth.has(num)) return memoDepth.get(num)!;
    if (stack.has(num)) return 0;
    stack.add(num);
    const m = byNum.get(num);
    if (!m) return 0;
    const r1 = parseRef(m.source?.team1?.name || m.team1_name);
    const r2 = parseRef(m.source?.team2?.name || m.team2_name);
    let d = 0;
    if (r1 && r1.kind === 'winner' && byNum.has(r1.matchNum)) d = Math.max(d, 1 + getDepth(r1.matchNum, stack));
    if (r2 && r2.kind === 'winner' && byNum.has(r2.matchNum)) d = Math.max(d, 1 + getDepth(r2.matchNum, stack));
    memoDepth.set(num, d);
    return d;
  };

  const courtsSet = new Set<string>();
  const sourceRefs = new Set<string>();
  const uniqueEntrySlots = new Set<string>();
  let earliestIso = '';
  let populated = false;
  let hasOurTeam = false;

  const builtMatches = rawMatches.map(m => {
    const iso = ottoTsToLocalIso(m.date_start);
    if (iso && (!earliestIso || iso < earliestIso)) earliestIso = iso;
    const court = m.court_name || '';
    if (court) courtsSet.add(court);

    const t1Id = m.team1_roster_id && m.team1_roster_id > 0 ? String(m.team1_roster_id) : '';
    const t2Id = m.team2_roster_id && m.team2_roster_id > 0 ? String(m.team2_roster_id) : '';
    const t1Standing = t1Id ? teamById.get(t1Id) : undefined;
    const t2Standing = t2Id ? teamById.get(t2Id) : undefined;
    const t1code = t1Id ? ottoTeamKey(t1Standing?.team_code, t1Id) : '';
    const t2code = t2Id ? ottoTeamKey(t2Standing?.team_code, t2Id) : '';

    const src1 = m.source?.team1?.name || '';
    const src2 = m.source?.team2?.name || '';
    if (src1) sourceRefs.add(src1);
    if (src2) sourceRefs.add(src2);
    if (src1 && !parseRef(src1)) uniqueEntrySlots.add(src1);
    if (src2 && !parseRef(src2)) uniqueEntrySlots.add(src2);

    const team1 = m.team1_name || src1 || 'TBD';
    const team2 = m.team2_name || src2 || 'TBD';

    if (t1Id || t2Id) populated = true;

    const isUs1 = (!!t1Id && t1Id === ourTeamId) || sameTeam(t1code, ourTeamCode);
    const isUs2 = (!!t2Id && t2Id === ourTeamId) || sameTeam(t2code, ourTeamCode);
    if (isUs1 || isUs2) hasOurTeam = true;

    const rawSets = [m.results?.set1, m.results?.set2, m.results?.set3]
      .map(parseSetScore)
      .filter((x): x is [number, number] => x !== null);
    const hasScores = Boolean(m.results?.winner || rawSets.length > 0);
    if (hasScores) populated = true;

    const team1Won = m.results?.winner === '1';
    const team2Won = m.results?.winner === '2';
    const sets = rawSets.map(([a, b]) => ({
      us: isUs2 ? b : a,
      them: isUs2 ? a : b,
      s1: a,
      s2: b,
    }));

    const r1 = parseRef(src1 || team1);
    const r2 = parseRef(src2 || team2);
    const topSourceId = r1 && byNum.has(r1.matchNum) ? r1.matchNum : null;
    const bottomSourceId = r2 && byNum.has(r2.matchNum) ? r2.matchNum : null;
    const workTeam = m.ref_name || m.source?.ref?.name || '';

    const isPlacement = isPlacementMatch(m.match_number);
    const depth = isPlacement ? 0 : getDepth(m.match_number);

    // Highlight predicted match if either slot references one of our pools
    const mentionsOurPool = [...ourPoolDisplayNames].some(
      dn => src1.toLowerCase().includes(dn.toLowerCase()) || src2.toLowerCase().includes(dn.toLowerCase()),
    );

    return {
      matchId: m.match_number,
      matchName: `Match ${m.match_number}`,
      time: fmtTime(iso),
      court,
      team1,
      team2,
      team1code: t1code,
      team2code: t2code,
      resolvedTeam1: team1,
      resolvedTeam2: team2,
      hasUs: isUs1 || isUs2,
      hasUsOrPool: isUs1 || isUs2 || mentionsOurPool,
      hasScores,
      team1Won,
      team2Won,
      weWon: hasScores && (team1Won || team2Won) && (isUs1 || isUs2) ? (isUs1 ? team1Won : team2Won) : null,
      sets,
      depth,
      isWinnersSide: !isPlacement,
      topSourceId,
      bottomSourceId,
      source1: src1,
      source2: src2,
      workTeam,
    };
  });

  const winnersOnly = builtMatches.filter(m => m.isWinnersSide);
  const placementMatches = builtMatches.filter(m => !m.isWinnersSide);
  const maxDepth = winnersOnly.reduce((acc, m) => Math.max(acc, m.depth), 0);
  const totalWinnersRounds = winnersOnly.length > 0 ? maxDepth + 1 : 0;

  const winnersRounds = [];
  const bracketRounds = [];
  for (let d = 0; d <= maxDepth && winnersOnly.length > 0; d++) {
    const roundMatches = winnersOnly.filter(m => m.depth === d);
    if (roundMatches.length === 0) continue;
    const label = roundLabelFromDistance(maxDepth - d, totalWinnersRounds);
    winnersRounds.push({
      label,
      isChampPath: true,
      matches: roundMatches.map(({ hasUsOrPool: _unused, ...rest }) => rest),
    });
    bracketRounds.push({
      label,
      matches: roundMatches.map(m => ({
        matchName: m.matchName,
        team1: m.team1,
        team2: m.team2,
        court: m.court,
        time: m.time,
        isPlacement: false,
        hasUs: m.hasUsOrPool,
      })),
    });
  }

  if (placementMatches.length > 0) {
    bracketRounds.push({
      label: 'Placement',
      matches: placementMatches.map(m => ({
        matchName: m.matchName,
        team1: m.team1,
        team2: m.team2,
        court: m.court,
        time: m.time,
        isPlacement: true,
        hasUs: m.hasUsOrPool,
      })),
    });
  }

  const teamCount = uniqueEntrySlots.size > 0
    ? uniqueEntrySlots.size
    : (winnersOnly.length > 0 ? winnersOnly.length + 1 : 0);

  const dateIso = earliestIso || ottoTsToLocalIso(summary.date_start);
  const finishRangeFormatted = finishRangeObj
    ? {
        best: ordinal(finishRangeObj.best),
        worst: ordinal(finishRangeObj.worst),
        note: totalTeams > 0
          ? `${ordinal(finishRangeObj.best)}–${ordinal(finishRangeObj.worst)} of ${totalTeams}`
          : `${ordinal(finishRangeObj.best)}–${ordinal(finishRangeObj.worst)}`,
      }
    : null;

  return {
    bracketName,
    completeName,
    uuid: summary.uuid,
    date: fmtDate(dateIso),
    startTime: fmtTime(earliestIso),
    courts: [...courtsSet].sort(naturalCompare),
    teamCount,
    populated,
    hasOurTeam,
    bracketRounds,
    activeView: {
      bracketName,
      completeName,
      shortKey: summary.display_name || '',
      courts: [...courtsSet].sort(naturalCompare),
      winnersRounds,
      placementMatches: placementMatches.map(({ hasUsOrPool: _unused, ...rest }) => rest),
      totalMatches: builtMatches.length,
      startTime: fmtTime(earliestIso),
      populated,
      finishRange: finishRangeFormatted,
    },
    sourceRefs,
  };
}

export function buildOttoTournamentData(
  bundle: OttoTournamentRawBundle,
  teamParam: string,
) {
  const { eventEsw, days, divisionName, standings, poolBrackets, bracketsByUuid, courts } = bundle;
  const courtNameById = new Map(courts.map(c => [c.uuid, c.name || c.short_name || '']));
  const teamById = new Map(standings.map(s => [String(s.team_id), s]));

  // Find our team in standings first, then fallback to pool teams
  let ourStanding = standings.find(s =>
    (s.team_code && sameTeam(s.team_code, teamParam)) || String(s.team_id) === teamParam,
  );

  const allPools = poolBrackets
    .filter((x): x is OttoPool => x.__typename === 'Pool')
    .sort((a, b) => (a.date_start || 0) - (b.date_start || 0) || (a.sort_priority ?? 999) - (b.sort_priority ?? 999));
  const allBracketSummaries = poolBrackets
    .filter((x): x is OttoBracketSummary => x.__typename === 'Bracket')
    .sort((a, b) => (a.date_start || 0) - (b.date_start || 0) || (a.sort_priority ?? 999) - (b.sort_priority ?? 999));

  if (!ourStanding) {
    for (const p of allPools) {
      const pt = (p.teams || []).find(t =>
        (t.team_code && sameTeam(t.team_code, teamParam)) || String(t.team_id) === teamParam,
      );
      if (pt) {
        ourStanding = { team_id: String(pt.team_id), team_name: pt.team_name, team_code: pt.team_code };
        break;
      }
    }
  }

  if (!ourStanding) return null;

  const TEAM_ID = String(ourStanding.team_id);
  const TEAM_NAME = ourStanding.team_name;
  const TEAM_CODE = ottoTeamKey(ourStanding.team_code, TEAM_ID);

  // Event metadata
  const eventName = eventEsw.long_name || 'Tournament';
  const venue = eventEsw.locations?.[0]?.location_name
    || eventEsw.locations?.[0]?.name
    || eventEsw.location
    || [eventEsw.city, eventEsw.state].filter(Boolean).join(', ')
    || '';

  const eventDates = days.length > 0
    ? [...days].sort()
    : [ottoTsToDate(eventEsw.date_start), ottoTsToDate(eventEsw.date_end)].filter(Boolean);
  const datesDisplay = eventDates.length > 0
    ? `${fmtDateLong(eventDates[0])}${eventDates.length > 1 && eventDates[eventDates.length - 1] !== eventDates[0] ? ` - ${fmtDateLong(eventDates[eventDates.length - 1])}` : ''}`
    : '';

  const resolveCourt = (courtId?: string | null, pool?: OttoPool): string => {
    if (courtId && courtNameById.has(courtId)) return courtNameById.get(courtId)!;
    const first = pool?.external?.courts_short_info?.[0];
    if (first?.uuid && courtNameById.has(first.uuid)) return courtNameById.get(first.uuid)!;
    return first?.short_name || '';
  };

  // Find every pool our team appears in
  const ourPools = allPools.filter(p =>
    (p.teams || []).some(t => String(t.team_id) === TEAM_ID)
    || (p.pb_stats || []).some(s => String(s.team_id) === TEAM_ID),
  );

  const pools = ourPools.map(p => ({
    poolName: formatPoolFullName(p.display_name, p.name),
    poolCourt: resolveCourt(p.matches?.[0]?.court_id, p),
    date: fmtDate(ottoTsToLocalIso(p.date_start)),
    standings: buildPoolStandings(mapPoolStatsToAesTeams(p, teamById), TEAM_CODE),
  }));

  const primaryPool = pools[0];
  const seedPoolRaw = ourPools[ourPools.length - 1] || null;
  const seedPoolStandings = pools[pools.length - 1]?.standings || [];
  const ourPoolDisplayNames = new Set(ourPools.map(p => p.display_name).filter(Boolean));

  // Build matches & work assignments from all pools + brackets
  const matches: {
    matchName: string; time: string; date: string; court: string;
    opponent: string; opponentCode: string; workTeam: string;
    hasScores: boolean; sets: { us: number | null; them: number | null }[];
    weWon: boolean | null; outcome: 'win' | 'loss' | 'tie' | null; isPoolPlay: boolean; timestamp: number;
  }[] = [];
  const workAssignments: {
    play: string; time: string; date: string; court: string; timestamp: number;
  }[] = [];

  const teamNameById = (tid?: string | null, fallback?: string | null): string => {
    if (tid && tid !== '0' && teamById.has(String(tid))) return teamById.get(String(tid))!.team_name;
    return fallback || 'TBD';
  };
  const teamCodeById = (tid?: string | null): string => {
    if (!tid || tid === '0') return '';
    const st = teamById.get(String(tid));
    return ottoTeamKey(st?.team_code, tid);
  };

  // 1) Pool matches & pool work assignments
  for (const p of allPools) {
    const pFullName = formatPoolFullName(p.display_name, p.name);
    for (const m of (p.matches || [])) {
      const t1 = String(m.team_id || '0');
      const t2 = String(m.opponent_id || '0');
      const ref = String(m.ref_team_id || '0');
      const iso = ottoTsToLocalIso(m.secs_start);
      const court = resolveCourt(m.court_id, p);
      const ts = iso ? new Date(iso).getTime() : Number.MAX_SAFE_INTEGER;

      if (t1 === TEAM_ID || t2 === TEAM_ID) {
        const iFirst = t1 === TEAM_ID;
        const oppId = iFirst ? t2 : t1;
        const oppFallback = iFirst ? m.source?.opponent?.name : m.source?.team?.name;
        const rawSets = (m.results?.sets || [])
          .map(parseSetScore)
          .filter((x): x is [number, number] => x !== null);
        const hasScores = Boolean(m.results?.winner_team?.roster_team_id || rawSets.length > 0);
        const winnerId = m.results?.winner_team?.roster_team_id ? String(m.results.winner_team.roster_team_id) : '';
        const sets = rawSets.map(([a, b]) => ({
          us: iFirst ? a : b,
          them: iFirst ? b : a,
        }));
        const setsUs = sets.filter(s => (s.us ?? 0) > (s.them ?? 0)).length;
        const setsThem = sets.filter(s => (s.them ?? 0) > (s.us ?? 0)).length;
        let outcome: 'win' | 'loss' | 'tie' | null = null;
        if (hasScores) {
          if (winnerId) outcome = winnerId === TEAM_ID ? 'win' : 'loss';
          else if (setsUs > setsThem) outcome = 'win';
          else if (setsThem > setsUs) outcome = 'loss';
          else if (sets.length > 0) outcome = 'tie';
        }
        const weWon = outcome === 'win' ? true : outcome === 'loss' ? false : null;

        matches.push({
          matchName: `${pFullName} · M${m.match_number ?? ''}`.replace(/\s*·\s*M$/, ''),
          time: fmtTime(iso),
          date: fmtDate(iso),
          court,
          opponent: teamNameById(oppId, oppFallback),
          opponentCode: teamCodeById(oppId),
          workTeam: teamNameById(ref, m.source?.ref?.name),
          hasScores,
          sets,
          weWon,
          outcome,
          isPoolPlay: true,
          timestamp: ts,
        });
      }

      if (ref === TEAM_ID) {
        workAssignments.push({
          play: `${pFullName}${m.match_number ? ` · Match ${m.match_number}` : ''}`,
          time: fmtTime(iso),
          date: fmtDate(iso),
          court,
          timestamp: ts,
        });
      }
    }
  }

  // 2) Bracket matches & bracket work assignments
  for (const bSum of allBracketSummaries) {
    const detail = bracketsByUuid[bSum.uuid];
    const bName = formatBracketName(bSum.display_name, bSum.name);
    for (const m of (detail?.matches || [])) {
      const t1 = m.team1_roster_id && m.team1_roster_id > 0 ? String(m.team1_roster_id) : '';
      const t2 = m.team2_roster_id && m.team2_roster_id > 0 ? String(m.team2_roster_id) : '';
      const iso = ottoTsToLocalIso(m.date_start);
      const court = m.court_name || '';
      const ts = iso ? new Date(iso).getTime() : Number.MAX_SAFE_INTEGER;

      if (t1 === TEAM_ID || t2 === TEAM_ID) {
        const iFirst = t1 === TEAM_ID;
        const oppId = iFirst ? t2 : t1;
        const oppName = iFirst
          ? (m.team2_name || m.source?.team2?.name || 'TBD')
          : (m.team1_name || m.source?.team1?.name || 'TBD');
        const rawSets = [m.results?.set1, m.results?.set2, m.results?.set3]
          .map(parseSetScore)
          .filter((x): x is [number, number] => x !== null);
        const hasScores = Boolean(m.results?.winner || rawSets.length > 0);
        const sets = rawSets.map(([a, b]) => ({
          us: iFirst ? a : b,
          them: iFirst ? b : a,
        }));
        const winnerFlag = m.results?.winner;
        const setsUs = sets.filter(s => (s.us ?? 0) > (s.them ?? 0)).length;
        const setsThem = sets.filter(s => (s.them ?? 0) > (s.us ?? 0)).length;
        let outcome: 'win' | 'loss' | 'tie' | null = null;
        if (hasScores) {
          if (winnerFlag === '1' || winnerFlag === '2') {
            outcome = (iFirst ? winnerFlag === '1' : winnerFlag === '2') ? 'win' : 'loss';
          } else if (setsUs > setsThem) outcome = 'win';
          else if (setsThem > setsUs) outcome = 'loss';
          else if (sets.length > 0) outcome = 'tie';
        }
        const weWon = outcome === 'win' ? true : outcome === 'loss' ? false : null;

        matches.push({
          matchName: `${bName} · Match ${m.match_number}`,
          time: fmtTime(iso),
          date: fmtDate(iso),
          court,
          opponent: oppName,
          opponentCode: teamCodeById(oppId),
          workTeam: m.ref_name || m.source?.ref?.name || '',
          hasScores,
          sets,
          weWon,
          outcome,
          isPoolPlay: false,
          timestamp: ts,
        });
      }

      if (m.ref_name && m.ref_name.trim().toLowerCase() === TEAM_NAME.trim().toLowerCase()) {
        workAssignments.push({
          play: `${bName} · Match ${m.match_number}`,
          time: fmtTime(iso),
          date: fmtDate(iso),
          court,
          timestamp: ts,
        });
      }
    }
  }

  matches.sort((a, b) => a.timestamp - b.timestamp);
  workAssignments.sort((a, b) => a.timestamp - b.timestamp);

  // 3) Compute finish ranges for playoff brackets & Round 2+ playoff pools.
  // Exclude Round 1 stepping-stone crossovers (they render under Crossover Rounds),
  // and keep Round 3+ Championship brackets anchored at 1st..K while sibling
  // Round 2 groups (e.g. Gold A + Gold B Pool + Gold C Pool, Silver A + Silver B)
  // share their tier's combined finish range.
  const totalTeams = standings.length || allPools.reduce((sum, p) => sum + (p.teams?.length || 0), 0);
  const finishRangeByUuid = new Map<string, { best: number; worst: number }>();

  const isCrossoverBracket = (b: OttoBracketSummary): boolean =>
    /crossover/i.test(b.name || '') || /^R1X/i.test(b.display_name || '');

  const roundNumOf = (dn?: string | null): number => {
    const m = (dn || '').match(/^R(\d+)/i);
    return m ? Number(m[1]) : 0;
  };

  const tierGroupKey = (name: string): string =>
    (name || '')
      .replace(/\b(Bracket|Pool|Group|Flight)\b/gi, '')
      .replace(/\s+[A-Z]$/i, '')
      .trim()
      .toLowerCase() || (name || '').toLowerCase();

  const maxDateStart = Math.max(
    0,
    ...allBracketSummaries.map(b => b.date_start || 0),
    ...allPools.map(p => p.date_start || 0),
  );
  const lastDayYmd = ottoTsToDate(maxDateStart);

  const laterRoundPools = allPools.filter(p =>
    /^R([2-9]|\d{2})/i.test(p.display_name || '')
    || (lastDayYmd && ottoTsToDate(p.date_start) === lastDayYmd && !/^R1/i.test(p.display_name || '')),
  );

  const playoffBrackets = allBracketSummaries.filter(b => !isCrossoverBracket(b));
  const hasRound2Playoffs = playoffBrackets.some(b => roundNumOf(b.display_name) === 2)
    || laterRoundPools.some(p => roundNumOf(p.display_name) === 2);

  type PlayoffRangeItem = { uuid: string; name: string; count: number; prio: number; tier: string; roundNum: number };
  const tierItems: PlayoffRangeItem[] = [];
  const champRoundItems: PlayoffRangeItem[] = [];

  for (const b of playoffBrackets) {
    const detail = bracketsByUuid[b.uuid];
    const ms = detail?.matches || [];
    const entrySlots = new Set<string>();
    for (const m of ms) {
      const s1 = m.source?.team1?.name || '';
      const s2 = m.source?.team2?.name || '';
      if (s1 && !/^(Winner|Loser)\s+of/i.test(s1)) entrySlots.add(s1);
      if (s2 && !/^(Winner|Loser)\s+of/i.test(s2)) entrySlots.add(s2);
    }
    const count = entrySlots.size || (ms.length > 0 ? Math.min(totalTeams, ms.length + 1) : 0);
    if (count === 0) continue;
    const rn = roundNumOf(b.display_name);
    const item: PlayoffRangeItem = {
      uuid: b.uuid,
      name: b.name || b.display_name,
      count,
      prio: tierSortPriority(b.name || b.display_name),
      tier: tierGroupKey(b.name || b.display_name),
      roundNum: rn,
    };
    if (hasRound2Playoffs && rn >= 3) champRoundItems.push(item);
    else tierItems.push(item);
  }

  for (const p of laterRoundPools) {
    const count = (p.pb_stats || []).length || (p.teams || []).length;
    if (count === 0) continue;
    tierItems.push({
      uuid: p.uuid,
      name: p.name || p.display_name,
      count,
      prio: tierSortPriority(p.name || p.display_name),
      tier: tierGroupKey(p.name || p.display_name),
      roundNum: roundNumOf(p.display_name),
    });
  }

  // Round 3+ championship brackets decide the top spots of their tier (e.g. 1st-3rd)
  for (const cItem of champRoundItems) {
    finishRangeByUuid.set(cItem.uuid, { best: 1, worst: cItem.count });
  }

  // Group Round 2 sibling pools/brackets by tier (e.g. Gold A + Gold B Pool + Gold C Pool)
  const tierGroups = new Map<string, { prio: number; items: PlayoffRangeItem[] }>();
  for (const item of tierItems) {
    if (!tierGroups.has(item.tier)) tierGroups.set(item.tier, { prio: item.prio, items: [] });
    const g = tierGroups.get(item.tier)!;
    g.prio = Math.min(g.prio, item.prio);
    g.items.push(item);
  }
  const orderedGroups = [...tierGroups.entries()].sort((a, b) => a[1].prio - b[1].prio || naturalCompare(a[0], b[0]));
  let offset = 0;
  for (const [, group] of orderedGroups) {
    const groupTotal = group.items.reduce((s, x) => s + x.count, 0);
    const best = offset + 1;
    const worst = offset + groupTotal;
    for (const item of group.items) {
      finishRangeByUuid.set(item.uuid, { best, worst });
    }
    offset += groupTotal;
  }

  // 4) Parse all brackets
  const parsedBrackets = allBracketSummaries.map(b =>
    parseOttoBracket(
      b,
      bracketsByUuid[b.uuid],
      teamById,
      TEAM_ID,
      TEAM_CODE,
      ourPoolDisplayNames,
      finishRangeByUuid.get(b.uuid) || null,
      totalTeams,
    ),
  );
  const parsedBracketByUuid = new Map(parsedBrackets.map(b => [b.uuid, b]));
  const poolByUuid = new Map(allPools.map(p => [p.uuid, p]));

  const activeBrackets: Record<string, ParsedBracketView['activeView']> = {};
  let activeBracket: ParsedBracketView['activeView'] | null = null;
  for (const pb of parsedBrackets) {
    activeBrackets[pb.bracketName] = pb.activeView;
    if (pb.hasOurTeam && !activeBracket) {
      activeBracket = pb.activeView;
    }
  }

  // 5) Build futurePaths & projection from seedPoolRaw.pb_finishes
  const ourStandingsIdx = seedPoolStandings.findIndex(s => s.isUs);
  const currentProjectedRank = ourStandingsIdx >= 0 ? ourStandingsIdx + 1 : 1;
  const seedPoolName = seedPoolRaw ? formatPoolFullName(seedPoolRaw.display_name, seedPoolRaw.name) : (primaryPool?.poolName || 'pool play');

  const futurePaths: {
    finishText: string; rank: number; isUs: boolean; teamAtRank?: string;
    nextPlay: string; nextPlayShort: string; court: string; time: string;
    bracketDate?: string; workCourt: string | null; workTime: string | null;
    finishRange?: string; bracketRounds?: ParsedBracketView['bracketRounds'];
    bracketTeamCount?: number; nextType: 'pool' | 'bracket' | null;
    nextOpponents?: string[];
    teamAtRankName: string | null; teamAtRankWon: number | null;
    teamAtRankLost: number | null; teamAtRankTiebreaker: string | null;
  }[] = [];

  const targetRanksByBracketUuid = new Map<string, number[]>();

  const seedFinishes = seedPoolRaw?.pb_finishes || [];
  const anySeedFinishAdvances = seedFinishes.some(fin => {
    const nm = fin.next_match;
    return Boolean(nm?.external?.pool_bracket_info?.uuid || (nm?.display_name && !/complete/i.test(nm.display_name)));
  });

  if (seedPoolRaw && anySeedFinishAdvances) {
    seedFinishes.forEach((fin, idx) => {
      const rank = idx + 1;
      const nm = fin.next_match;
      const nr = fin.next_ref;
      const info = nm?.external?.pool_bracket_info;
      const targetUuid = info?.uuid || '';
      const isTargetBracket = info?.is_pool === 0;
      const targetBracket = targetUuid ? parsedBracketByUuid.get(targetUuid) : undefined;
      const targetPool = targetUuid ? poolByUuid.get(targetUuid) : undefined;
      const isDoneRow = !targetUuid && (!nm?.display_name || /complete/i.test(nm.display_name));

      const standingRow = seedPoolStandings[idx];
      const nextIso = ottoTsToLocalIso(nm?.secs_start);
      const refIso = ottoTsToLocalIso(nr?.secs_start);
      const fr = targetUuid ? finishRangeByUuid.get(targetUuid) : undefined;
      const finishRange = fr ? `${ordinal(fr.best)}–${ordinal(fr.worst)}` : '';

      let nextPlay = isDoneRow ? 'Tournament play complete' : (nm?.display_name || '');
      let nextPlayShort = isDoneRow ? 'Done' : (nm?.display_name || '');
      let nextType: 'pool' | 'bracket' | null = null;
      let nextOpponents: string[] | undefined;

      if (targetBracket) {
        nextPlay = targetBracket.bracketName;
        nextPlayShort = targetBracket.bracketName;
        nextType = 'bracket';
        const list = targetRanksByBracketUuid.get(targetUuid) || [];
        list.push(rank);
        targetRanksByBracketUuid.set(targetUuid, list);
      } else if (targetPool) {
        nextPlay = formatPoolFullName(targetPool.display_name, targetPool.name);
        nextPlayShort = targetPool.name || targetPool.display_name;
        nextType = 'pool';
        const list = targetRanksByBracketUuid.get(targetUuid) || [];
        list.push(rank);
        targetRanksByBracketUuid.set(targetUuid, list);
        const ourRef = `${ordinal(rank)}-${seedPoolRaw.display_name}`.toLowerCase();
        nextOpponents = (targetPool.pb_stats || [])
          .map(s => s.name)
          .filter(n => n && n.toLowerCase() !== ourRef && n.toLowerCase() !== TEAM_NAME.toLowerCase());
      } else if (isTargetBracket) {
        nextType = 'bracket';
      }

      futurePaths.push({
        finishText: `${ordinal(rank)} in Pool`,
        rank,
        isUs: standingRow ? standingRow.isUs : false,
        teamAtRank: standingRow?.teamName,
        nextPlay,
        nextPlayShort,
        court: isDoneRow ? '' : (nm?.court || ''),
        time: isDoneRow ? '' : (fmtTime(nextIso) || (nm?.start_time_string || '').replace(/\u202f/g, ' ')),
        bracketDate: isDoneRow ? '' : fmtDate(nextIso),
        workCourt: isDoneRow ? null : (nr?.court || null),
        workTime: isDoneRow ? null : (fmtTime(refIso) || (nr?.start_time_string ? nr.start_time_string.replace(/\u202f/g, ' ') : null)),
        finishRange: finishRange || undefined,
        bracketRounds: targetBracket?.bracketRounds,
        bracketTeamCount: targetBracket?.teamCount,
        nextType,
        nextOpponents,
        teamAtRankName: standingRow?.teamName || null,
        teamAtRankWon: standingRow ? standingRow.matchesWon : null,
        teamAtRankLost: standingRow ? standingRow.matchesLost : null,
        teamAtRankTiebreaker: standingRow?.tiebreaker || null,
      });
    });
  }

  // 6) Build projection tree for Projected Path section
  const projection = futurePaths.length > 0 && seedPoolRaw
    ? {
        name: seedPoolName,
        kind: 'pool' as const,
        branches: futurePaths.map(fp => ({
          label: ordinal(fp.rank),
          node: {
            name: fp.nextPlay || 'Next Round',
            kind: (fp.nextType === 'bracket' ? 'division' : 'pool') as 'division' | 'pool',
            finishRange: fp.finishRange,
            branches: [
              ...(fp.time || fp.court
                ? [{
                    label: fp.bracketDate || 'Next',
                    node: {
                      name: [fp.time, fp.court].filter(Boolean).join(' · '),
                      kind: 'bracket' as const,
                      branches: [],
                    },
                  }]
                : []),
              ...(fp.workTime || fp.workCourt
                ? [{
                    label: 'Work',
                    node: {
                      name: [fp.workTime, fp.workCourt].filter(Boolean).join(' · '),
                      kind: 'bracket' as const,
                      branches: [],
                    },
                  }]
                : []),
            ],
          },
        })),
      }
    : null;

  // 7) Build bracketCards (all Brackets + Round 2+ playoff Pools such as Gold B Pool / Gold C Pool / Silver Pool)
  const bracketSummaryByUuid = new Map(allBracketSummaries.map(b => [b.uuid, b]));
  const bracketCards = parsedBrackets.map(pb => {
    const rawSum = bracketSummaryByUuid.get(pb.uuid);
    const isCrossover = rawSum ? isCrossoverBracket(rawSum) : false;
    const rn = rawSum ? roundNumOf(rawSum.display_name) : 0;
    const fr = finishRangeByUuid.get(pb.uuid);
    const finishRange = isCrossover
      ? ''
      : fr
        ? `${ordinal(fr.best)}–${ordinal(fr.worst)}`
        : (pb.teamCount > 0 ? `1st–${ordinal(pb.teamCount)}` : '1st–2nd');
    const feedingRanks = targetRanksByBracketUuid.get(pb.uuid) || [];
    const relation: 'direct' | 'chained' | 'other' = feedingRanks.length > 0 || pb.hasOurTeam ? 'direct' : 'other';
    const detail = pb.hasOurTeam
      ? 'Your team is slotted in this bracket'
      : feedingRanks.length > 0
        ? `If you finish ${feedingRanks.map(ordinal).join(' or ')} in ${seedPoolName}`
        : '';

    return {
      bracketName: pb.bracketName,
      finishRange,
      bracketDate: pb.date,
      time: pb.startTime,
      teamCount: pb.teamCount,
      bracketRounds: pb.bracketRounds,
      relation,
      detail,
      sortKey: isCrossover
        ? -100
        : (hasRound2Playoffs && rn >= 3)
          ? 0
          : (fr ? fr.best * 10 + tierSortPriority(pb.bracketName) : tierSortPriority(pb.bracketName) * 100),
      confirmed: pb.hasOurTeam,
    };
  });

  // Also add Round 2+ playoff pools (e.g., Gold B Pool, Gold C Pool, Silver Pool, Bronze Pool)
  // so Sunday playoff groups show together alongside sibling brackets like Gold A.
  for (const p of laterRoundPools) {
    const pCardName = (p.name || p.display_name || '').trim();
    const displayCardName = /\bpool\b/i.test(pCardName) ? pCardName : `${pCardName} Pool`;
    if (bracketCards.some(c => c.bracketName.toLowerCase() === displayCardName.toLowerCase())) continue;

    const isOurPool = (p.teams || []).some(t => String(t.team_id) === TEAM_ID)
      || (p.pb_stats || []).some(s => String(s.team_id) === TEAM_ID);
    const feedingRanks = targetRanksByBracketUuid.get(p.uuid) || [];
    const fr = finishRangeByUuid.get(p.uuid);
    const finishRange = fr ? `${ordinal(fr.best)}–${ordinal(fr.worst)}` : '1st–3rd';
    const poolCount = (p.pb_stats || []).length || (p.teams || []).length;
    const poolMatches = [...(p.matches || [])].sort((a, b) => (a.secs_start || 0) - (b.secs_start || 0) || (a.match_number || 0) - (b.match_number || 0));

    let earliestIso = '';
    const courtsSet = new Set<string>();
    let populated = (p.teams || []).length > 0;
    const builtMatches = poolMatches.map((m, idx) => {
      const iso = ottoTsToLocalIso(m.secs_start);
      if (iso && (!earliestIso || iso < earliestIso)) earliestIso = iso;
      const court = resolveCourt(m.court_id, p);
      if (court) courtsSet.add(court);
      const t1Id = m.team_id && m.team_id !== '0' ? String(m.team_id) : '';
      const t2Id = m.opponent_id && m.opponent_id !== '0' ? String(m.opponent_id) : '';
      if (t1Id || t2Id) populated = true;
      const t1code = teamCodeById(t1Id);
      const t2code = teamCodeById(t2Id);
      const team1 = teamNameById(t1Id, m.source?.team?.name);
      const team2 = teamNameById(t2Id, m.source?.opponent?.name);
      const isUs1 = t1Id === TEAM_ID;
      const isUs2 = t2Id === TEAM_ID;
      const rawSets = (m.results?.sets || []).map(parseSetScore).filter((x): x is [number, number] => x !== null);
      const hasScores = Boolean(m.results?.winner_team?.roster_team_id || rawSets.length > 0);
      if (hasScores) populated = true;
      const winnerId = m.results?.winner_team?.roster_team_id ? String(m.results.winner_team.roster_team_id) : '';
      const team1Won = hasScores && !!t1Id && winnerId === t1Id;
      const team2Won = hasScores && !!t2Id && winnerId === t2Id;
      const sets = rawSets.map(([a, b]) => ({
        us: isUs2 ? b : a,
        them: isUs2 ? a : b,
        s1: a,
        s2: b,
      }));
      const workTeam = teamNameById(m.ref_team_id, m.source?.ref?.name);
      return {
        matchId: m.match_number || idx + 1,
        matchName: `Match ${m.match_number || idx + 1}`,
        time: fmtTime(iso),
        court,
        team1,
        team2,
        team1code: t1code,
        team2code: t2code,
        resolvedTeam1: team1,
        resolvedTeam2: team2,
        hasUs: isUs1 || isUs2,
        hasScores,
        team1Won,
        team2Won,
        weWon: hasScores && (team1Won || team2Won) && (isUs1 || isUs2) ? (isUs1 ? team1Won : team2Won) : null,
        sets,
        depth: 0,
        isWinnersSide: true,
        workTeam: workTeam === 'TBD' ? '' : workTeam,
      };
    });

    const poolRounds = builtMatches.length > 0
      ? [{
          label: 'Pool Matches',
          matches: builtMatches.map(m => ({
            matchName: m.matchName,
            team1: m.team1,
            team2: m.team2,
            court: m.court,
            time: m.time,
            isPlacement: false,
            hasUs: m.hasUs || feedingRanks.length > 0,
          })),
        }]
      : [];

    if (builtMatches.length > 0) {
      activeBrackets[displayCardName] = {
        bracketName: displayCardName,
        completeName: formatPoolFullName(p.display_name, p.name),
        shortKey: p.display_name || '',
        courts: [...courtsSet].sort(naturalCompare),
        winnersRounds: [{ label: 'Pool Matches', isChampPath: false, matches: builtMatches }],
        placementMatches: [],
        totalMatches: builtMatches.length,
        startTime: fmtTime(earliestIso),
        populated,
        finishRange: fr ? { best: ordinal(fr.best), worst: ordinal(fr.worst), note: `${ordinal(fr.best)}–${ordinal(fr.worst)}` } : null,
      };
    }

    // If our team is in this Round 2 pool AND this pool still feeds a later Championship bracket,
    // leave `confirmed: false` so the Championship bracket keeps its "Prediction · you could land here" banner.
    const feedsLaterRound = isOurPool && seedPoolRaw?.uuid === p.uuid && anySeedFinishAdvances;
    const relation: 'direct' | 'chained' | 'other' = (isOurPool || feedingRanks.length > 0) ? 'direct' : 'other';
    const detail = isOurPool
      ? (feedsLaterRound
          ? 'Your Sunday group · finish 1st to advance to the Championship'
          : 'Your team is slotted in this playoff pool')
      : feedingRanks.length > 0
        ? `If you finish ${feedingRanks.map(ordinal).join(' or ')} in ${seedPoolName}`
        : '';

    bracketCards.push({
      bracketName: displayCardName,
      finishRange,
      bracketDate: fmtDate(earliestIso || ottoTsToLocalIso(p.date_start)),
      time: fmtTime(earliestIso),
      teamCount: poolCount,
      bracketRounds: poolRounds,
      relation,
      detail,
      sortKey: fr ? fr.best * 10 + tierSortPriority(displayCardName) : tierSortPriority(displayCardName) * 100,
      confirmed: isOurPool && !feedsLaterRound,
    });
  }

  bracketCards.sort((a, b) => a.sortKey - b.sortKey || naturalCompare(a.bracketName, b.bracketName));

  // 8) Build finalStandings from divisionTeamsStanding when official ranks exist
  const rankedStandings = standings
    .filter(s => s.division_standing?.rank && s.division_standing.rank > 0)
    .sort((a, b) => (a.division_standing!.rank!) - (b.division_standing!.rank!) || naturalCompare(a.team_name, b.team_name));

  const rankCounts = new Map<number, number>();
  for (const s of rankedStandings) {
    const r = s.division_standing!.rank!;
    rankCounts.set(r, (rankCounts.get(r) || 0) + 1);
  }

  const finalStandings = rankedStandings.map(s => {
    const r = s.division_standing!.rank!;
    const heading = s.division_standing?.heading && s.division_standing.heading !== 'None'
      ? s.division_standing.heading
      : '';
    return {
      overallRank: r,
      tied: (rankCounts.get(r) || 0) > 1,
      teamName: s.team_name,
      teamCode: ottoTeamKey(s.team_code, s.team_id),
      bracket: heading,
      bracketRank: r,
      isUs: String(s.team_id) === TEAM_ID || sameTeam(ottoTeamKey(s.team_code, s.team_id), TEAM_CODE),
    };
  });

  const lastDate = eventDates[eventDates.length - 1];
  const eventComplete = lastDate ? new Date(`${lastDate}T23:59:59`) < new Date() : false;

  return {
    team: TEAM_NAME,
    teamCode: TEAM_CODE,
    teamId: TEAM_ID,
    event: eventName,
    venue,
    dates: datesDisplay,
    division: divisionName,
    fetchedAt: new Date().toISOString(),
    poolName: primaryPool?.poolName || '',
    poolCourt: primaryPool?.poolCourt || '',
    poolStandings: primaryPool?.standings || [],
    pools,
    matches,
    workAssignments,
    futurePaths,
    chainedPaths: [],
    bracketCards,
    projection,
    currentProjectedRank,
    activeBracket,
    activeBrackets,
    finalStandings,
    eventNotes: parseOttoEventNotes(eventEsw.event_notes),
    totalTeams,
    eventComplete,
    buildId: process.env.NEXT_PUBLIC_BUILD_ID || '',
    debug: {
      source: 'otto',
      eswId: eventEsw.esw_id,
      eventDates,
      totalPools: allPools.length,
      totalBrackets: allBracketSummaries.length,
    },
  };
}

export async function getOttoTournamentData(rawEvent: string, divisionId: string, teamParam: string) {
  const meta = await resolveOttoMeta(rawEvent);
  if (!meta) return { status: 404, body: { error: 'Event not found' } };

  const divisionName = meta.divisions.find(d => String(d.division_id) === divisionId)?.name || 'Division';

  const [standData, pbData, courtsData] = await Promise.all([
    ottoGql<{ divisionTeamsStanding?: OttoTeamStanding[] | null }>(
      Q_DIVISION_STANDING,
      { eswId: meta.eswId, divisionId },
      meta.eswId,
    ),
    ottoGql<{ divisionPoolBrackets?: (OttoPool | OttoBracketSummary)[] | null }>(
      Q_DIVISION_POOL_BRACKETS,
      { eswId: meta.eswId, divisionId },
      meta.eswId,
    ),
    ottoGql<{ courts?: OttoCourt[] | null }>(Q_COURTS, { eswId: meta.eswId }, meta.eswId),
  ]);

  const poolBrackets = pbData?.divisionPoolBrackets || [];
  const standings = standData?.divisionTeamsStanding || [];
  if (poolBrackets.length === 0 && standings.length === 0) {
    return {
      status: 404,
      body: {
        error: 'Event data not available yet. The event schedule may not have been published.',
        event: meta.eventEsw.long_name || 'Tournament',
        venue: '',
        dates: '',
        division: divisionName,
        fetchedAt: new Date().toISOString(),
        poolName: '', poolCourt: '', poolStandings: [], matches: [],
        workAssignments: [], futurePaths: [], activeBracket: null, finalStandings: [],
      },
    };
  }

  // Fetch full match details for every bracket in parallel
  const bracketSummaries = poolBrackets.filter((x): x is OttoBracketSummary => x.__typename === 'Bracket');
  const bracketEntries = await Promise.all(
    bracketSummaries.map(async b => {
      const res = await ottoGql<{ bracket?: OttoBracketDetail | null }>(
        Q_BRACKET,
        { id: meta.eswId, poolId: b.uuid },
        meta.eswId,
      );
      return [b.uuid, res?.bracket || null] as const;
    }),
  );
  const bracketsByUuid: Record<string, OttoBracketDetail> = {};
  for (const [uuid, detail] of bracketEntries) {
    if (detail) bracketsByUuid[uuid] = detail;
  }

  const built = buildOttoTournamentData(
    {
      eventEsw: meta.eventEsw,
      days: meta.days,
      divisionName,
      standings,
      poolBrackets,
      bracketsByUuid,
      courts: courtsData?.courts || [],
    },
    teamParam,
  );

  if (!built) {
    return { status: 404, body: { error: `Team ${teamParam} not found in this division` } };
  }

  return { status: 200, body: built };
}

export function buildOttoDivisionData(bundle: {
  eventName: string;
  standings: OttoTeamStanding[];
  poolBrackets: (OttoPool | OttoBracketSummary)[];
  courts: OttoCourt[];
  anyBracketScored?: boolean;
}) {
  const { eventName, standings, poolBrackets, courts, anyBracketScored = false } = bundle;
  const courtNameById = new Map(courts.map(c => [c.uuid, c.name || c.short_name || '']));
  const teamById = new Map(standings.map(s => [String(s.team_id), s]));

  const rawPools = poolBrackets
    .filter((x): x is OttoPool => x.__typename === 'Pool')
    .sort((a, b) => (a.date_start || 0) - (b.date_start || 0) || (a.sort_priority ?? 999) - (b.sort_priority ?? 999));

  const pools = rawPools.map((p, idx) => {
    const courtsList = (p.external?.courts_short_info || [])
      .map(c => courtNameById.get(c.uuid) || c.short_name)
      .filter(Boolean);
    const stats = p.pb_stats || [];
    const complete = stats.length > 0 && stats.every(s => s.rank > 0);
    const mapped = mapPoolStatsToAesTeams(p, teamById);
    return {
      name: formatPoolFullName(p.display_name, p.name),
      courts: [...new Set(courtsList)],
      date: fmtDate(ottoTsToLocalIso(p.date_start)),
      order: p.sort_priority ?? idx + 1,
      complete,
      standings: buildPoolStandings(mapped, ''),
    };
  });

  const poolPlayComplete = anyBracketScored || (pools.length > 0 && pools.every(p => p.complete));

  const seeds = standings
    .filter(s => s.division_standing?.seed && s.division_standing.seed > 0)
    .map(s => ({
      seed: s.division_standing!.seed!,
      teamName: s.team_name,
      teamCode: ottoTeamKey(s.team_code, s.team_id),
      displayCode: s.team_code || '',
      club: '',
    }))
    .sort((a, b) => a.seed - b.seed || naturalCompare(a.teamName, b.teamName));

  const courtMap = new Map<string, {
    poolName: string; date: string; complete: boolean;
    teams: { teamName: string; teamCode: string; displayCode: string }[];
  }[]>();
  for (const pool of pools) {
    const teams = pool.standings.map(s => ({
      teamName: s.teamName,
      teamCode: s.teamCode,
      displayCode: s.displayCode,
    }));
    for (const court of pool.courts) {
      if (!courtMap.has(court)) courtMap.set(court, []);
      courtMap.get(court)!.push({ poolName: pool.name, date: pool.date, complete: pool.complete, teams });
    }
  }
  const courtEntries = [...courtMap.entries()]
    .map(([name, entries]) => ({ name, entries }))
    .sort((a, b) => naturalCompare(a.name, b.name));

  return {
    event: eventName,
    poolPlayComplete,
    pools,
    seeds,
    courts: courtEntries,
  };
}

export async function getOttoDivisionData(rawEvent: string, divisionId: string) {
  const meta = await resolveOttoMeta(rawEvent);
  if (!meta) return null;

  const [standData, pbData, courtsData] = await Promise.all([
    ottoGql<{ divisionTeamsStanding?: OttoTeamStanding[] | null }>(
      Q_DIVISION_STANDING,
      { eswId: meta.eswId, divisionId },
      meta.eswId,
    ),
    ottoGql<{ divisionPoolBrackets?: (OttoPool | OttoBracketSummary)[] | null }>(
      Q_DIVISION_POOL_BRACKETS,
      { eswId: meta.eswId, divisionId },
      meta.eswId,
    ),
    ottoGql<{ courts?: OttoCourt[] | null }>(Q_COURTS, { eswId: meta.eswId }, meta.eswId),
  ]);

  return buildOttoDivisionData({
    eventName: meta.eventEsw.long_name || 'Tournament',
    standings: standData?.divisionTeamsStanding || [],
    poolBrackets: pbData?.divisionPoolBrackets || [],
    courts: courtsData?.courts || [],
  });
}

export function buildOttoCourtSchedule(bundle: {
  eventName: string;
  courts: OttoCourt[];
  rangeMatches: OttoRangeMatch[];
}) {
  const courtNameById = new Map(bundle.courts.map(c => [c.uuid, c.name || c.short_name || '']));
  const daysSet = new Set<string>();
  const courtsSet = new Set<string>();

  const matches = bundle.rangeMatches
    .map(m => {
      const start = ottoTsToLocalIso(m.secs_start);
      const court = (m.court_id && courtNameById.get(m.court_id)) || '';
      if (!start || !court) return null;
      const date = start.slice(0, 10);
      daysSet.add(date);
      courtsSet.add(court);

      const sets = (m.results?.sets || []).filter(Boolean);
      const hasScores = Boolean(m.results?.winner_team?.roster_team_id || sets.length > 0);
      const scoreText = sets.join(', ');

      return {
        matchId: hashStringToInt(m.match_id),
        date,
        start,
        time: fmtTime(start),
        court,
        division: m.division_name || '',
        play: m.match_name || '',
        team1: m.external?.team_display_name || 'TBD',
        team2: m.external?.opponent_display_name || 'TBD',
        team1Id: m.team_id && Number(m.team_id) > 0 ? Number(m.team_id) : null,
        team2Id: m.opponent_id && Number(m.opponent_id) > 0 ? Number(m.opponent_id) : null,
        hasScores,
        scoreText,
      };
    })
    .filter((x): x is NonNullable<typeof x> => x !== null);

  return {
    event: bundle.eventName,
    days: [...daysSet].sort(),
    courts: [...courtsSet].sort(naturalCompare),
    matches,
  };
}

export async function getOttoCourtSchedule(rawEvent: string) {
  const meta = await resolveOttoMeta(rawEvent);
  if (!meta) return null;

  const days = meta.days.length > 0
    ? [...meta.days].sort()
    : [ottoTsToDate(meta.eventEsw.date_start), ottoTsToDate(meta.eventEsw.date_end)].filter(Boolean);
  if (days.length === 0) {
    return { event: meta.eventEsw.long_name || 'Tournament', days: [], courts: [], matches: [] };
  }

  const [courtsData, ...dayRangeResults] = await Promise.all([
    ottoGql<{ courts?: OttoCourt[] | null }>(Q_COURTS, { eswId: meta.eswId }, meta.eswId),
    ...days.map(d =>
      ottoGql<{ dayRangeMatches?: { items?: OttoRangeMatch[] | null } | null }>(
        Q_RANGE_MATCHES,
        { eswId: meta.eswId, after: d, before: addDays(d, 1) },
        meta.eswId,
      ),
    ),
  ]);

  const seenMatchIds = new Set<string>();
  const rangeMatches: OttoRangeMatch[] = [];
  for (const res of dayRangeResults) {
    for (const item of (res?.dayRangeMatches?.items || [])) {
      if (item.match_id && seenMatchIds.has(item.match_id)) continue;
      if (item.match_id) seenMatchIds.add(item.match_id);
      rangeMatches.push(item);
    }
  }

  return buildOttoCourtSchedule({
    eventName: meta.eventEsw.long_name || 'Tournament',
    courts: courtsData?.courts || [],
    rangeMatches,
  });
}
