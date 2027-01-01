export interface SetScore {
  us: number | null;
  them: number | null;
  s1?: number | null;
  s2?: number | null;
}

export type MatchOutcome = 'win' | 'loss' | 'tie' | null;

export interface PoolMatch {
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
  outcome?: MatchOutcome;
  isPoolPlay: boolean;
  poolName?: string;
  unscheduled?: boolean;
  timestamp?: number;
}

export interface WorkAssignment {
  play: string;
  time: string;
  date: string;
  court: string;
  timestamp?: number;
}

export interface EventNote {
  title: string;
  text: string;
}

export interface BracketRoundMatch {
  matchName: string;
  team1: string;
  team2: string;
  court: string;
  time: string;
  isPlacement: boolean;
  hasUs: boolean;
}

export interface BracketRound {
  label: string;
  matches: BracketRoundMatch[];
}

export interface FuturePath {
  finishText: string;
  rank: number;
  isUs?: boolean;
  teamAtRank?: string;
  nextPlay: string;
  nextPlayShort: string;
  court: string;
  time: string;
  bracketDate?: string;
  workCourt: string | null;
  workTime: string | null;
  note?: string;
  opponentResolved?: string;
  finishRange?: string;
  seed?: number | null;
  bracketRounds?: BracketRound[];
  bracketTeamCount?: number;
  nextType?: 'pool' | 'bracket' | null;
  nextOpponents?: string[];
  teamAtRankName?: string | null;
  teamAtRankWon?: number | null;
  teamAtRankLost?: number | null;
  teamAtRankTiebreaker?: string | null;
}

export interface ChainedBracket {
  bracketName: string;
  via: string;
  bracketDate: string;
  time: string;
  bracketRounds: BracketRound[];
  bracketTeamCount: number;
  finishRange: string;
}

export interface ProjectionBranch {
  label: string;
  node: ProjectionNode;
}

export interface ProjectionNode {
  name: string;
  kind: 'pool' | 'bracket' | 'division';
  finishRange?: string;
  branches: ProjectionBranch[];
}

export interface BracketCard {
  bracketName: string;
  finishRange: string;
  bracketDate: string;
  time: string;
  teamCount: number;
  bracketRounds: BracketRound[];
  relation: 'direct' | 'chained' | 'other';
  detail: string;
  sortKey: number;
  confirmed: boolean;
}

export interface ActiveBracketMatch {
  matchId: number;
  matchName: string;
  time: string;
  court: string;
  team1: string;
  team2: string;
  team1code: string;
  team2code: string;
  resolvedTeam1: string;
  resolvedTeam2: string;
  hasUs: boolean;
  hasScores: boolean;
  team1Won: boolean;
  team2Won: boolean;
  weWon: boolean | null;
  sets: SetScore[];
  depth: number;
  isWinnersSide: boolean;
  topSourceId?: number | null;
  bottomSourceId?: number | null;
  source1?: string;
  source2?: string;
  workTeam?: string;
}

export interface ActiveBracketRound {
  label: string;
  isChampPath: boolean;
  matches: ActiveBracketMatch[];
}

export interface ActiveBracket {
  bracketName: string;
  completeName: string;
  shortKey?: string;
  date?: string;
  courts: string[];
  winnersRounds: ActiveBracketRound[];
  placementMatches: ActiveBracketMatch[];
  poolStandings?: Standing[];
  totalMatches: number;
  startTime: string;
  populated: boolean;
  finishRange: { best: string; worst: string; note: string } | null;
}

export interface Standing {
  teamName: string;
  teamCode: string;
  displayCode?: string;
  isUs: boolean;
  matchesWon: number;
  matchesLost: number;
  setsWon: number;
  setsLost: number;
  matchPct: string;
  setPercent?: number | null;
  pointRatio?: number | null;
  finishRank: number | null;
  overallRank: number | null;
  finishRankText: string;
  tiebreaker: string | null;
}

export interface PoolInfo {
  poolName: string;
  poolCourt: string;
  date: string;
  standings: Standing[];
  scheduledMatchCount?: number;
  unscheduledMatchCount?: number;
}

export interface FinalStandingRow {
  overallRank: number;
  tied: boolean;
  teamName: string;
  bracket: string;
  bracketRank: number;
  isUs: boolean;
}

export interface TournamentData {
  team: string;
  teamCode: string;
  teamId: string;
  event: string;
  venue: string;
  dates: string;
  division: string;
  fetchedAt: string;
  poolName: string;
  poolCourt: string;
  poolStandings: Standing[];
  pools: PoolInfo[];
  matches: PoolMatch[];
  workAssignments: WorkAssignment[];
  futurePaths: FuturePath[];
  chainedPaths: ChainedBracket[];
  bracketCards: BracketCard[];
  projection: ProjectionNode | null;
  currentProjectedRank: number;
  activeBracket: ActiveBracket | null;
  activeBrackets: Record<string, ActiveBracket>;
  finalStandings: FinalStandingRow[];
  eventNotes?: EventNote[];
  totalTeams: number;
  eventComplete: boolean;
  buildId?: string;
}

export interface TeamOption {
  teamId: string;
  teamName: string;
  teamCode: string;
  displayCode?: string;
  club: string;
  pool: string;
}

export interface SavedTournament {
  eventId: string;
  divisionId: string;
  eventName: string;
  teamCode: string;
  teamName?: string;
  addedAt: number;
}

export type View = 'hub' | 'tracker' | 'brackets' | 'work' | 'standings' | 'pools' | 'seeds' | 'courts';

export interface DivisionPoolStanding {
  teamName: string;
  teamCode: string;
  displayCode?: string;
  matchesWon: number;
  matchesLost: number;
  setsWon: number;
  setsLost: number;
  finishRank: number | null;
  finishRankText: string;
}

export interface DivisionPool {
  name: string;
  courts: string[];
  date: string;
  order: number;
  complete: boolean;
  standings: DivisionPoolStanding[];
}

export interface DivisionSeed {
  seed: number;
  teamName: string;
  teamCode: string;
  displayCode?: string;
  club: string;
}

export interface DivisionCourt {
  name: string;
  entries: {
    poolName: string;
    date: string;
    complete: boolean;
    teams: { teamName: string; teamCode: string; displayCode?: string }[];
  }[];
}

export interface DivisionData {
  event: string;
  poolPlayComplete: boolean;
  pools: DivisionPool[];
  seeds: DivisionSeed[];
  courts: DivisionCourt[];
}

export interface CourtMatch {
  matchId: number;
  date: string;
  start: string;
  time: string;
  court: string;
  division: string;
  play: string;
  team1: string;
  team2: string;
  team1Id: number | null;
  team2Id: number | null;
  hasScores: boolean;
  scoreText: string;
}

export interface CourtSchedule {
  event: string;
  days: string[];
  courts: string[];
  matches: CourtMatch[];
}

export function sameTeam(a: string | null | undefined, b: string | null | undefined): boolean {
  if (!a || !b) return false;
  return a.toLowerCase() === b.toLowerCase();
}

// Return a printable club team code (e.g. "g16alamo2ls"), filtering out bare
// internal numeric IDs used as fallback keys on high school events.
export function clubTeamCode(code: string | null | undefined): string {
  const c = (code || '').trim();
  if (!c || /^-?\d+$/.test(c)) return '';
  return c;
}

export function timeAgo(iso: string): string {
  const diff = Math.floor((Date.now() - new Date(iso).getTime()) / 1000);
  if (diff < 60) return `${diff}s ago`;
  if (diff < 3600) return `${Math.floor(diff / 60)}m ago`;
  return `${Math.floor(diff / 3600)}h ago`;
}

export const WEEKDAYS: Record<string, string> = {
  Sun: 'Sunday', Mon: 'Monday', Tue: 'Tuesday', Wed: 'Wednesday',
  Thu: 'Thursday', Fri: 'Friday', Sat: 'Saturday',
};

export const MONTHS: Record<string, string> = {
  Jan: 'January', Feb: 'February', Mar: 'March', Apr: 'April', May: 'May', Jun: 'June',
  Jul: 'July', Aug: 'August', Sep: 'September', Oct: 'October', Nov: 'November', Dec: 'December',
};

export function splitDateLabel(formatted: string, year: string): { weekday: string; full: string } {
  if (!formatted) return { weekday: '', full: '' };
  const [wd, rest = ''] = formatted.split(', ');
  const weekday = WEEKDAYS[wd] || '';
  const m = rest.match(/^([A-Za-z]+)\s+(\d+)$/);
  const full = m ? `${MONTHS[m[1]] || m[1]} ${m[2]}${year ? `, ${year}` : ''}` : rest;
  return { weekday, full };
}

const MONTH_NAMES = Object.keys(MONTHS);

export function dateKey(formatted: string): number {
  const mm = (formatted || '').match(/([A-Za-z]{3,})\s+(\d+)/);
  if (!mm) return -1;
  const mon = MONTH_NAMES.indexOf(mm[1].slice(0, 3));
  return mon < 0 ? -1 : mon * 100 + parseInt(mm[2]);
}
