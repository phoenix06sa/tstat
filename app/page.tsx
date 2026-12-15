'use client';

import { useEffect, useState, useCallback, useRef, Suspense } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import type {
  CourtSchedule,
  DivisionData,
  PoolInfo,
  SavedTournament,
  TeamOption,
  TournamentData,
  View,
} from '@/components/tracker/types';
import { sameTeam, timeAgo } from '@/components/tracker/types';
import { ScenarioModal } from '@/components/tracker/ScenarioModal';
import { PoolDaysSection } from '@/components/tracker/PoolDaysSection';
import { BracketSection } from '@/components/tracker/BracketSection';
import { BracketsView } from '@/components/tracker/BracketsView';
import { HubSummary, ScheduleActions } from '@/components/tracker/HubSummary';
import { EventNotesCard } from '@/components/tracker/EventNotesCard';
import {
  CourtPlayView,
  DivisionPoolsView,
  SeedsView,
  StandingsView,
  WorkView,
} from '@/components/tracker/DivisionViews';

const VALID_VIEWS = new Set<View>(['hub', 'tracker', 'brackets', 'work', 'standings', 'pools', 'seeds', 'courts']);

function parseViewParam(v: string | null): View {
  return v && VALID_VIEWS.has(v as View) ? (v as View) : 'hub';
}

// Club volleyball seasons run Sep–Aug (e.g. Dec 2026 → "2026–27", Jun 2026 → "2025–26")
function seasonLabel(datesDisplay?: string): string {
  const m = (datesDisplay || '').match(/([A-Za-z]{3})\s+\d+,\s*(\d{4})/);
  if (!m) return '2026–27';
  const mon = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'].indexOf(m[1]);
  const yr = parseInt(m[2]);
  if (mon < 0 || !yr) return '2026–27';
  const startYr = mon >= 8 ? yr : yr - 1;
  return `${startYr}–${String((startYr + 1) % 100).padStart(2, '0')}`;
}

function teamInitials(name?: string): string {
  const words = (name || '')
    .replace(/\(.*?\)/g, '')
    .split(/\s+/)
    .filter(w => w && !['of', 'at', 'the', '&', 'vbc', 'vb'].includes(w.toLowerCase()));
  if (words.length === 0) return 'TS';
  if (words.length === 1) return words[0].slice(0, 2).toUpperCase();
  return `${words[0][0]}${words[1][0]}`.toUpperCase();
}

export default function Home() {
  return (
    <Suspense fallback={<div className="min-h-screen tf-canvas flex items-center justify-center text-muted">Loading…</div>}>
      <HomeContent />
    </Suspense>
  );
}

function HomeContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const [data, setData] = useState<TournamentData | null>(null);
  const [teams, setTeams] = useState<TeamOption[]>([]);
  // defaultTeam = user's saved home team (persisted in localStorage);
  // selectedTeam = whichever team is currently being viewed (may be a
  // temporary peek/scout from Division Pool Play, Starting Seeds, or dropdown).
  const [defaultTeam, setDefaultTeam] = useState('');
  const [selectedTeam, setSelectedTeam] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [lastRefresh, setLastRefresh] = useState('');
  const [config, setConfig] = useState<{ eventId: string; divisionId: string; eventName: string } | null>(null);
  const [savedTournaments, setSavedTournaments] = useState<SavedTournament[]>([]);
  const [showTournamentSwitcher, setShowTournamentSwitcher] = useState(false);
  const [confirmDeleteKey, setConfirmDeleteKey] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [ready, setReady] = useState(false);
  const [view, setView] = useState<View>(() => parseViewParam(searchParams.get('view')));
  const [peekSource, setPeekSource] = useState<View | null>(null);
  const [divisionData, setDivisionData] = useState<DivisionData | null>(null);
  const [divisionLoading, setDivisionLoading] = useState(false);
  const [courtSched, setCourtSched] = useState<CourtSchedule | null>(null);
  const [courtSchedLoading, setCourtSchedLoading] = useState(false);
  const [schedDay, setSchedDay] = useState('');
  const [schedCourt, setSchedCourt] = useState('');
  const courtInit = useRef(false);
  const [expandedRanks, setExpandedRanks] = useState<Set<number>>(new Set());
  const projInit = useRef(false);
  const fetchSeq = useRef(0);
  const [scenarioPool, setScenarioPool] = useState<PoolInfo | null>(null);

  const urlEvent = searchParams.get('event');
  const urlDivision = searchParams.get('division');
  const urlTeam = searchParams.get('team');

  useEffect(() => {
    try {
      const raw = localStorage.getItem('tracker_savedTournaments');
      if (!raw) return;
      const parsed: SavedTournament[] = JSON.parse(raw);
      if (!Array.isArray(parsed)) return;
      // Deduplicate by eventId|divisionId|teamCode (keeping named / newest entry)
      const byKey = new Map<string, SavedTournament>();
      for (const s of parsed) {
        if (!s?.eventId || !s?.divisionId || !s?.teamCode) continue;
        const k = `${s.eventId}|${s.divisionId}|${String(s.teamCode).toLowerCase()}`;
        const prev = byKey.get(k);
        if (!prev || (s.addedAt || 0) >= (prev.addedAt || 0)) {
          byKey.set(k, {
            ...prev,
            ...s,
            eventName: s.eventName || prev?.eventName || '',
            teamName: s.teamName || prev?.teamName || '',
          });
        }
      }
      const deduped = [...byKey.values()];
      if (deduped.length !== parsed.length) {
        localStorage.setItem('tracker_savedTournaments', JSON.stringify(deduped));
      }
      setSavedTournaments(deduped);
    } catch { /* ignore */ }
  }, []);

  useEffect(() => {
    const stale = savedTournaments.filter(s => !s.eventName || s.eventName === 'Tournament');
    if (stale.length === 0) return;
    let cancelled = false;
    (async () => {
      const updated = [...savedTournaments];
      let changed = false;
      for (const s of stale) {
        try {
          const res = await fetch(`/api/event-info?event=${s.eventId}`);
          if (!res.ok) continue;
          const json = await res.json();
          if (json.name) {
            const entry = updated.find(u => u.eventId === s.eventId && u.divisionId === s.divisionId && u.teamCode === s.teamCode);
            if (entry) { entry.eventName = json.name; changed = true; }
          }
        } catch { /* ignore */ }
      }
      if (!cancelled && changed) {
        localStorage.setItem('tracker_savedTournaments', JSON.stringify(updated));
        setSavedTournaments(updated);
      }
    })();
    return () => { cancelled = true; };
  }, [savedTournaments]);

  // Only re-run when the URL's tournament/team params actually change —
  // never when ?view= changes during normal in-app navigation.
  useEffect(() => {
    if (urlEvent && urlDivision && urlTeam) {
      localStorage.setItem('tracker_eventId', urlEvent);
      localStorage.setItem('tracker_divisionId', urlDivision);
      localStorage.setItem('tracker_defaultTeam', urlTeam);
      const saved: SavedTournament[] = JSON.parse(localStorage.getItem('tracker_savedTournaments') || '[]');
      const existing = saved.find(s => s.eventId === urlEvent && s.divisionId === urlDivision && s.teamCode === urlTeam);
      if (!existing) {
        saved.push({ eventId: urlEvent, divisionId: urlDivision, eventName: '', teamCode: urlTeam, addedAt: Date.now() });
        localStorage.setItem('tracker_savedTournaments', JSON.stringify(saved));
        setSavedTournaments(saved);
      }
      setConfig({ eventId: urlEvent, divisionId: urlDivision, eventName: existing?.eventName || '' });
      setDefaultTeam(urlTeam);
      setSelectedTeam(urlTeam);
      setReady(true);
      return;
    }

    const eventId = localStorage.getItem('tracker_eventId');
    const divisionId = localStorage.getItem('tracker_divisionId');
    const eventName = localStorage.getItem('tracker_eventName');
    const savedDefaultTeam = localStorage.getItem('tracker_defaultTeam');

    if (!eventId || !divisionId) {
      router.push('/setup');
      return;
    }

    setConfig({ eventId, divisionId, eventName: eventName || 'Tournament' });
    if (savedDefaultTeam) {
      setDefaultTeam(savedDefaultTeam);
      setSelectedTeam(savedDefaultTeam);
      setReady(true);
    } else {
      router.push('/setup');
    }
  }, [router, urlEvent, urlDivision, urlTeam]);

  const activeEventId = config?.eventId || '';
  const activeDivisionId = config?.divisionId || '';

  useEffect(() => {
    if (!activeEventId || !activeDivisionId) return;
    let cancelled = false;
    fetch(`/api/teams?event=${activeEventId}&division=${activeDivisionId}`)
      .then(r => r.json())
      .then(d => { if (!cancelled) setTeams(d.teams || []); })
      .catch(() => { /* ignore */ });
    return () => { cancelled = true; };
  }, [activeEventId, activeDivisionId]);

  const fetchData = useCallback(async (teamCode: string) => {
    if (!activeEventId || !activeDivisionId) return;
    const seq = ++fetchSeq.current;
    setLoading(true);
    setError('');
    try {
      const res = await fetch(`/api/tournament?team=${teamCode}&event=${activeEventId}&division=${activeDivisionId}&t=${Date.now()}`);
      if (!res.ok) {
        const errorText = await res.text();
        let message = `HTTP ${res.status}: ${errorText || 'Unknown error'}`;
        try {
          const json = JSON.parse(errorText);
          if (json.error) message = json.error;
        } catch { /* keep raw text */ }
        throw new Error(message);
      }
      const json = await res.json();
      if (json.error) throw new Error(json.error);
      // Drop stale response if user already switched tournament or team
      if (seq !== fetchSeq.current) return;

      const runningBuild = process.env.NEXT_PUBLIC_BUILD_ID;
      const liveBuild: string | undefined = json.buildId;
      if (runningBuild && liveBuild && runningBuild !== liveBuild &&
          sessionStorage.getItem('reloadedForBuild') !== liveBuild) {
        sessionStorage.setItem('reloadedForBuild', liveBuild);
        window.location.reload();
        return;
      }

      setData(json);
      setLastRefresh(new Date().toISOString());
    } catch (e) {
      if (seq === fetchSeq.current) setError(String(e));
    } finally {
      if (seq === fetchSeq.current) setLoading(false);
    }
  }, [activeEventId, activeDivisionId]);

  useEffect(() => { if (selectedTeam && activeEventId && activeDivisionId) fetchData(selectedTeam); }, [fetchData, selectedTeam, activeEventId, activeDivisionId]);

  const fetchDivision = useCallback(async () => {
    if (!activeEventId || !activeDivisionId) return;
    setDivisionLoading(true);
    try {
      const res = await fetch(`/api/division?event=${activeEventId}&division=${activeDivisionId}&t=${Date.now()}`);
      const json = await res.json();
      if (!json.error) setDivisionData(json);
    } catch { /* ignore */ } finally {
      setDivisionLoading(false);
    }
  }, [activeEventId, activeDivisionId]);

  const onDivisionView = view === 'pools' || view === 'seeds';
  useEffect(() => {
    if (onDivisionView && activeEventId && activeDivisionId && !divisionData && !divisionLoading) fetchDivision();
  }, [onDivisionView, activeEventId, activeDivisionId, divisionData, divisionLoading, fetchDivision]);
  useEffect(() => {
    if (!onDivisionView || !activeEventId || !activeDivisionId) return;
    const id = setInterval(() => fetchDivision(), 90_000);
    return () => clearInterval(id);
  }, [onDivisionView, activeEventId, activeDivisionId, fetchDivision]);

  const fetchCourtSched = useCallback(async () => {
    if (!activeEventId || !activeDivisionId) return;
    setCourtSchedLoading(true);
    try {
      const res = await fetch(`/api/court-schedule?event=${activeEventId}&division=${activeDivisionId}&t=${Date.now()}`);
      const json = await res.json();
      if (!json.error) setCourtSched(json);
    } catch { /* ignore */ } finally {
      setCourtSchedLoading(false);
    }
  }, [activeEventId, activeDivisionId]);
  useEffect(() => {
    if (view === 'courts' && activeEventId && activeDivisionId && !courtSched && !courtSchedLoading) fetchCourtSched();
  }, [view, activeEventId, activeDivisionId, courtSched, courtSchedLoading, fetchCourtSched]);
  useEffect(() => {
    if (view !== 'courts' || !activeEventId || !activeDivisionId) return;
    const id = setInterval(() => fetchCourtSched(), 90_000);
    return () => clearInterval(id);
  }, [view, activeEventId, activeDivisionId, fetchCourtSched]);

  useEffect(() => {
    if (!courtSched || courtInit.current || courtSched.days.length === 0) return;
    courtInit.current = true;
    const todayIso = (() => { const n = new Date(); return `${n.getFullYear()}-${String(n.getMonth() + 1).padStart(2, '0')}-${String(n.getDate()).padStart(2, '0')}`; })();
    const day = courtSched.days.includes(todayIso) ? todayIso : courtSched.days[courtSched.days.length - 1];
    setSchedDay(day);
    const tid = data?.teamId;
    const teamName = (data?.team || '').toLowerCase();
    const ourMatch = courtSched.matches.find(m => m.date === day && (
      (tid != null && (String(m.team1Id) === String(tid) || String(m.team2Id) === String(tid))) ||
      m.team1.toLowerCase() === teamName || m.team2.toLowerCase() === teamName));
    setSchedCourt(ourMatch ? ourMatch.court : '');
  }, [courtSched, data]);

  useEffect(() => {
    if (data?.projection && !projInit.current) {
      const started = data.futurePaths.some(f => ((f.teamAtRankWon ?? 0) + (f.teamAtRankLost ?? 0)) > 0);
      setExpandedRanks(started && data.currentProjectedRank ? new Set([data.currentProjectedRank]) : new Set());
      projInit.current = true;
    }
  }, [data]);

  useEffect(() => {
    if (!selectedTeam || !config) return;
    const interval = setInterval(() => fetchData(selectedTeam), 90_000);
    return () => clearInterval(interval);
  }, [fetchData, selectedTeam, config]);

  useEffect(() => {
    if (!data || !config) return;
    const eventName = data.event || '';
    if (eventName && config.eventName !== eventName) {
      setConfig(prev => prev ? { ...prev, eventName } : prev);
      localStorage.setItem('tracker_eventName', eventName);
    }
    const saved: SavedTournament[] = JSON.parse(localStorage.getItem('tracker_savedTournaments') || '[]');
    let changed = false;
    for (const s of saved) {
      if (s.eventId === config.eventId && s.divisionId === config.divisionId && s.teamCode === selectedTeam) {
        if (eventName && s.eventName !== eventName) { s.eventName = eventName; changed = true; }
        if (data.team && s.teamName !== data.team) { s.teamName = data.team; changed = true; }
      }
    }
    if (changed) {
      localStorage.setItem('tracker_savedTournaments', JSON.stringify(saved));
      setSavedTournaments(saved);
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data]);

  // Keep the browser URL aligned with the active tournament/team/view so
  // switching tournaments never leaves stale ?event=/?team= params behind in
  // the address bar (which otherwise snapped back on the next navigation).
  function syncBrowserUrl(
    opts: { view?: View; eventId?: string; divisionId?: string; teamCode?: string },
    push: boolean,
  ) {
    if (typeof window === 'undefined') return;
    const url = new URL(window.location.href);
    const ev = opts.eventId ?? config?.eventId;
    const div = opts.divisionId ?? config?.divisionId;
    // Keep URL ?team= anchored to defaultTeam unless explicitly switching defaults,
    // so temporary scouting/peeking never overwrites a bookmarked team on refresh.
    const tc = opts.teamCode ?? (defaultTeam || selectedTeam);
    if (url.searchParams.has('event') || url.searchParams.has('division') || url.searchParams.has('team')) {
      if (ev) url.searchParams.set('event', ev);
      if (div) url.searchParams.set('division', div);
      if (tc) url.searchParams.set('team', tc);
    }
    const nextView = opts.view ?? view;
    if (nextView === 'hub') url.searchParams.delete('view');
    else url.searchParams.set('view', nextView);
    if (push) window.history.pushState({ trackerView: nextView }, '', url.toString());
    else window.history.replaceState({ trackerView: nextView }, '', url.toString());
  }

  // Temporarily view another team in this division WITHOUT changing the user's
  // saved default team (so they can scout freely and return in one tap).
  function handleTeamChange(code: string) {
    setSelectedTeam(code);
    setData(null);
    projInit.current = false;
    courtInit.current = false;
  }

  function handleSelectDivisionTeam(code: string) {
    const sourceView: View | null = view === 'pools' || view === 'seeds' ? view : null;
    setPeekSource(sourceView);
    setSelectedTeam(code);
    setData(null);
    projInit.current = false;
    courtInit.current = false;
    setView('tracker');
    syncBrowserUrl({ view: 'tracker' }, true);
    window.scrollTo(0, 0);
  }

  function restoreDefaultTeamIfPeeking() {
    setPeekSource(null);
    if (defaultTeam && !sameTeam(selectedTeam, defaultTeam)) {
      setSelectedTeam(defaultTeam);
      setData(null);
      projInit.current = false;
      courtInit.current = false;
    }
  }

  function returnToMyTeam() {
    setPeekSource(null);
    if (!defaultTeam) return;
    setSelectedTeam(defaultTeam);
    setData(null);
    projInit.current = false;
    courtInit.current = false;
    window.scrollTo(0, 0);
  }

  function makeSelectedTeamDefault() {
    if (!config || !selectedTeam) return;
    setPeekSource(null);
    setDefaultTeam(selectedTeam);
    localStorage.setItem('tracker_defaultTeam', selectedTeam);
    const teamName = data?.team || teams.find(t => sameTeam(t.teamCode, selectedTeam))?.teamName || '';
    const saved: SavedTournament[] = JSON.parse(localStorage.getItem('tracker_savedTournaments') || '[]');
    const targetKey = tournamentKey({ eventId: config.eventId, divisionId: config.divisionId, teamCode: selectedTeam });
    const exists = saved.some(s => tournamentKey(s) === targetKey);
    if (!exists) {
      saved.push({
        eventId: config.eventId,
        divisionId: config.divisionId,
        eventName: config.eventName || data?.event || '',
        teamCode: selectedTeam,
        teamName,
        addedAt: Date.now(),
      });
      localStorage.setItem('tracker_savedTournaments', JSON.stringify(saved));
      setSavedTournaments(saved);
    }
    syncBrowserUrl({ teamCode: selectedTeam }, false);
  }

  function handleReconfigure() {
    router.push('/setup');
  }

  function handleTrackAnotherTeamInEvent() {
    setShowTournamentSwitcher(false);
    if (config?.eventId) {
      const qs = new URLSearchParams({ event: config.eventId });
      if (config.eventName) qs.set('eventName', config.eventName);
      router.push(`/setup?${qs.toString()}`);
    } else {
      router.push('/setup');
    }
  }

  function openView(v: View) {
    if (v !== 'tracker') restoreDefaultTeamIfPeeking();
    setView(v);
    syncBrowserUrl({ view: v }, true);
    window.scrollTo(0, 0);
  }

  function tournamentKey(t: { eventId: string; divisionId: string; teamCode: string }) {
    return `${t.eventId}|${t.divisionId}|${t.teamCode.toLowerCase()}`;
  }

  function backToHub() {
    if (view === 'tracker' && peekSource) {
      const dest = peekSource;
      restoreDefaultTeamIfPeeking();
      setView(dest);
      syncBrowserUrl({ view: dest }, false);
      window.scrollTo(0, 0);
      return;
    }
    restoreDefaultTeamIfPeeking();
    setView('hub');
    syncBrowserUrl({ view: 'hub' }, false);
    window.scrollTo(0, 0);
  }

  useEffect(() => {
    const onPop = () => {
      const s = window.history.state as { trackerView?: View } | null;
      const fromUrl = parseViewParam(new URLSearchParams(window.location.search).get('view'));
      const nextView = s?.trackerView ?? fromUrl;
      if (nextView !== 'tracker') {
        setPeekSource(null);
        setSelectedTeam(prev => {
          if (defaultTeam && !sameTeam(prev, defaultTeam)) {
            setData(null);
            projInit.current = false;
            courtInit.current = false;
            return defaultTeam;
          }
          return prev;
        });
      }
      setView(nextView);
    };
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, [defaultTeam]);

  function switchTournament(t: SavedTournament) {
    // Bump addedAt so the most recently used tournaments naturally rise to the top
    const updated = savedTournaments.map(s =>
      tournamentKey(s) === tournamentKey(t) ? { ...s, addedAt: Date.now() } : s
    );
    localStorage.setItem('tracker_savedTournaments', JSON.stringify(updated));
    setSavedTournaments(updated);

    localStorage.setItem('tracker_eventId', t.eventId);
    localStorage.setItem('tracker_divisionId', t.divisionId);
    localStorage.setItem('tracker_eventName', t.eventName || '');
    localStorage.setItem('tracker_defaultTeam', t.teamCode);
    fetchSeq.current++; // invalidate any in-flight request for the previous tournament
    setConfig({ eventId: t.eventId, divisionId: t.divisionId, eventName: t.eventName || '' });
    setDefaultTeam(t.teamCode);
    setSelectedTeam(t.teamCode);
    setData(null);
    setDivisionData(null);
    setCourtSched(null);
    projInit.current = false;
    courtInit.current = false;
    setConfirmDeleteKey(null);
    setShowTournamentSwitcher(false);
    syncBrowserUrl({ eventId: t.eventId, divisionId: t.divisionId, teamCode: t.teamCode }, false);
  }

  function removeTournament(t: SavedTournament) {
    const targetKey = tournamentKey(t);
    const isCurrent = !!config && targetKey === tournamentKey({ eventId: config.eventId, divisionId: config.divisionId, teamCode: defaultTeam || selectedTeam });
    const updated = savedTournaments.filter(s => tournamentKey(s) !== targetKey);
    localStorage.setItem('tracker_savedTournaments', JSON.stringify(updated));
    setSavedTournaments(updated);
    setConfirmDeleteKey(null);

    if (isCurrent) {
      if (updated.length > 0) {
        const next = [...updated].sort((a, b) => (b.addedAt || 0) - (a.addedAt || 0))[0];
        localStorage.setItem('tracker_eventId', next.eventId);
        localStorage.setItem('tracker_divisionId', next.divisionId);
        localStorage.setItem('tracker_eventName', next.eventName || '');
        localStorage.setItem('tracker_defaultTeam', next.teamCode);
        fetchSeq.current++;
        setConfig({ eventId: next.eventId, divisionId: next.divisionId, eventName: next.eventName || '' });
        setDefaultTeam(next.teamCode);
        setSelectedTeam(next.teamCode);
        setData(null);
        setDivisionData(null);
        setCourtSched(null);
        projInit.current = false;
        courtInit.current = false;
        syncBrowserUrl({ eventId: next.eventId, divisionId: next.divisionId, teamCode: next.teamCode }, false);
      } else {
        localStorage.removeItem('tracker_eventId');
        localStorage.removeItem('tracker_divisionId');
        localStorage.removeItem('tracker_eventName');
        localStorage.removeItem('tracker_defaultTeam');
        setShowTournamentSwitcher(false);
        router.push('/setup');
      }
    }
  }

  function getShareUrl(): string {
    if (!config || !selectedTeam) return '';
    const base = typeof window !== 'undefined' ? window.location.origin : '';
    const qs = new URLSearchParams({
      event: config.eventId,
      division: config.divisionId,
      team: selectedTeam,
    });
    if (view !== 'hub') qs.set('view', view);
    return `${base}/?${qs.toString()}`;
  }

  const poolGroups: Record<string, TeamOption[]> = {};
  for (const t of teams) {
    if (!poolGroups[t.pool]) poolGroups[t.pool] = [];
    poolGroups[t.pool].push(t);
  }

  const isPeeking = !!defaultTeam && !!selectedTeam && !sameTeam(selectedTeam, defaultTeam);
  const defaultTeamName =
    teams.find(t => sameTeam(t.teamCode, defaultTeam))?.teamName ||
    savedTournaments.find(
      s => s.eventId === config?.eventId && s.divisionId === config?.divisionId && sameTeam(s.teamCode, defaultTeam)
    )?.teamName ||
    'your team';

  if (!ready) {
    return <div className="min-h-screen tf-canvas flex items-center justify-center text-muted">Loading…</div>;
  }

  return (
    <div className="min-h-screen tf-canvas text-fg font-sans pb-8">
      {/* Compact Sticky Top Bar — crisp TrueFit white header with comfortable top breathing room */}
      <div className="bg-panel border-b border-line sticky top-0 z-20 shadow-[0_1px_2px_rgba(23,35,59,0.04)]">
        <div className={`h-[3px] w-full ${isPeeking ? 'bg-amber-500' : 'bg-accent'}`} />
        <div className="px-4 pt-4 pb-3">
          <div className="max-w-2xl mx-auto">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2.5 flex-1 min-w-0">
                <span className="monogram h-9 w-9 text-sm">{teamInitials(data?.team)}</span>
                <div className="min-w-0">
                  <div className="heading text-fg text-base sm:text-lg truncate">
                    {data?.team || 'Loading…'}
                  </div>
                  <div className="text-muted text-xs truncate">
                    {data?.poolName || config?.eventName || ''}
                    {lastRefresh ? ` · ${timeAgo(lastRefresh)}` : ''}
                  </div>
                </div>
              </div>
              <div className="flex items-center gap-1.5 sm:gap-2">
                <button
                  onClick={async () => {
                    const url = getShareUrl();
                    if (!url) return;
                    try {
                      await navigator.clipboard.writeText(url);
                    } catch {
                      window.prompt('Copy this share link:', url);
                    }
                    setCopied(true);
                    setTimeout(() => setCopied(false), 2000);
                  }}
                  className={`text-sm px-2.5 sm:px-3 py-2 rounded-lg border transition-all active:scale-95 shrink-0 ${copied ? 'bg-emerald-50 border-emerald-300 text-emerald-700' : 'bg-panel hover:bg-panel-2 border-line text-fg'}`}
                  title="Copy share link"
                >
                  {copied ? '✓' : '🔗'}
                </button>
                <button
                  onClick={() => { setShowTournamentSwitcher(v => !v); setConfirmDeleteKey(null); }}
                  className={`text-sm px-2.5 sm:px-3 py-2 rounded-lg border transition-all active:scale-95 shrink-0 ${showTournamentSwitcher ? 'bg-[#edf3fc] border-accent/40 text-accent-hi' : 'bg-panel hover:bg-panel-2 border-line text-fg'}`}
                  title="Switch tournament or team"
                >
                  📋
                </button>
                <button
                  onClick={handleReconfigure}
                  className="bg-panel hover:bg-panel-2 border border-line text-fg text-sm px-2.5 sm:px-3 py-2 rounded-lg transition-all active:scale-95 shrink-0"
                  title="Configure event"
                >
                  ⚙
                </button>
                <button
                  onClick={() => fetchData(selectedTeam)}
                  disabled={loading}
                  className="bg-panel hover:bg-panel-2 border border-line text-fg disabled:opacity-40 text-sm px-2.5 sm:px-3 py-2 rounded-lg flex items-center gap-1.5 transition-all active:scale-95 shrink-0"
                  title="Refresh"
                >
                  <span className={loading ? 'animate-spin inline-block' : ''}>↻</span>
                  <span className="hidden sm:inline">{loading ? 'Loading…' : 'Refresh'}</span>
                </button>
              </div>
            </div>

            {showTournamentSwitcher && (() => {
              const currentKey = config ? tournamentKey({ eventId: config.eventId, divisionId: config.divisionId, teamCode: defaultTeam || selectedTeam }) : '';
              const ordered = [...savedTournaments].sort((a, b) => {
                const aCur = tournamentKey(a) === currentKey ? 0 : 1;
                const bCur = tournamentKey(b) === currentKey ? 0 : 1;
                if (aCur !== bCur) return aCur - bCur;
                return (b.addedAt || 0) - (a.addedAt || 0);
              });
              return (
                <div className="mt-2.5 panel p-3 space-y-2.5 shadow-lg">
                  <div className="flex items-center justify-between">
                    <div className="eyebrow">
                      Saved Tournaments ({ordered.length})
                    </div>
                    <button
                      onClick={() => { setShowTournamentSwitcher(false); setConfirmDeleteKey(null); }}
                      className="text-xs font-medium text-muted hover:text-fg px-2.5 py-1 rounded-lg bg-panel-2"
                    >
                      Done
                    </button>
                  </div>

                  <div className="space-y-1.5 max-h-64 overflow-y-auto pr-0.5">
                    {ordered.map(t => {
                      const key = tournamentKey(t);
                      const isCurrent = key === currentKey;
                      const confirming = confirmDeleteKey === key;
                      return (
                        <div
                          key={key}
                          className={`flex items-center gap-2 p-2.5 rounded-xl border transition-colors ${
                            isCurrent
                              ? 'bg-[#edf3fc] border-accent/35'
                              : 'bg-ink border-line hover:bg-panel-2/70'
                          }`}
                        >
                          <button
                            onClick={() => {
                              setConfirmDeleteKey(null);
                              if (isCurrent) setShowTournamentSwitcher(false);
                              else switchTournament(t);
                            }}
                            className="flex-1 min-w-0 text-left"
                          >
                            <div className="flex items-center gap-1.5">
                              <span className={`text-sm font-semibold truncate ${isCurrent ? 'text-accent-hi' : 'text-fg'}`}>
                                {t.eventName || `Event ${t.eventId.slice(0, 8)}…`}
                              </span>
                              {isCurrent && (
                                <span className="text-[10px] font-bold uppercase tracking-wide text-white bg-accent rounded px-1.5 py-0.5 shrink-0">
                                  Active
                                </span>
                              )}
                            </div>
                            <div className="text-xs text-muted truncate mt-0.5">
                              {t.teamName || t.teamCode}
                            </div>
                          </button>

                          {confirming ? (
                            <div className="flex items-center gap-1 shrink-0">
                              <button
                                onClick={() => removeTournament(t)}
                                className="text-xs font-semibold text-white bg-rose-600 hover:bg-rose-700 active:scale-95 px-2.5 py-1.5 rounded-lg transition-all"
                              >
                                Delete
                              </button>
                              <button
                                onClick={() => setConfirmDeleteKey(null)}
                                className="text-xs font-medium text-muted hover:text-fg px-2 py-1.5 rounded-lg bg-panel border border-line"
                              >
                                Cancel
                              </button>
                            </div>
                          ) : (
                            <button
                              onClick={() => setConfirmDeleteKey(key)}
                              className="w-9 h-9 rounded-lg flex items-center justify-center text-muted hover:text-rose-600 hover:bg-rose-50 active:scale-95 transition-all shrink-0"
                              title="Remove tournament"
                              aria-label={`Remove ${t.eventName || 'tournament'}`}
                            >
                              <svg className="w-4 h-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                                <polyline points="3 6 5 6 21 6" />
                                <path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6" />
                                <path d="M10 11v6" />
                                <path d="M14 11v6" />
                                <path d="M9 6V4a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2" />
                              </svg>
                            </button>
                          )}
                        </div>
                      );
                    })}
                  </div>

                  <div className="space-y-1.5 pt-2 border-t border-line">
                    {config?.eventId && (
                      <button
                        onClick={handleTrackAnotherTeamInEvent}
                        className="w-full text-center text-xs font-semibold text-accent-hi bg-[#edf3fc] hover:bg-[#e2ecfa] py-2.5 border border-accent/25 rounded-lg transition-colors"
                      >
                        + Track another team in this event
                      </button>
                    )}
                    <button
                      onClick={handleReconfigure}
                      className="w-full text-center text-xs font-medium text-muted hover:text-fg py-2 border border-dashed border-line-hi rounded-lg transition-colors"
                    >
                      + Add another tournament
                    </button>
                  </div>
                </div>
              );
            })()}
          </div>
        </div>

        {/* Unmistakable Scouting/Peek banner whenever viewing another team */}
        {isPeeking && (
          <div className="bg-amber-50 border-t border-amber-200 px-4 py-2.5">
            <div className="max-w-2xl mx-auto flex flex-wrap items-center justify-between gap-2">
              <div className="text-xs text-amber-950 leading-snug min-w-0">
                <span className="font-bold">👀 Viewing {data?.team || 'another team'}</span>
                <span className="text-amber-800"> · Not your default team</span>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <button
                  onClick={returnToMyTeam}
                  className="btn-primary !py-1.5 !px-3 !text-xs"
                >
                  ← Back to {defaultTeamName}
                </button>
                <button
                  onClick={makeSelectedTeamDefault}
                  className="text-xs font-semibold text-amber-900 hover:underline px-1.5 py-1"
                >
                  Make default
                </button>
              </div>
            </div>
          </div>
        )}
      </div>

      {/* Scrollable Event Context */}
      {data && (
        <div className="bg-panel/75 border-b border-line px-4 py-3">
          <div className="max-w-2xl mx-auto">
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0">
                <div className="heading text-fg text-sm">{data.event}</div>
                <div className="text-muted text-xs mt-0.5">
                  {[data.venue, data.dates, data.division ? `${data.division} Division` : ''].filter(Boolean).join(' · ')}
                </div>
              </div>
              <span className="shrink-0 text-[10px] font-bold uppercase tracking-wider text-accent-hi bg-[#edf3fc] border border-accent/20 rounded-full px-2.5 py-0.5 tnum">
                {seasonLabel(data.dates)}
              </span>
            </div>
          </div>
        </div>
      )}

      <div className="max-w-2xl mx-auto px-4 py-6 space-y-6">
        {error && (
          <div className="bg-rose-50 border border-rose-200 rounded-xl p-4 text-rose-800 text-sm">{error}</div>
        )}

        {view === 'hub' && (() => {
          const bracketCount = (data?.bracketCards || []).filter(c => c.finishRange).length;
          const tiles: {
            target: View | null;
            emoji: string;
            title: string;
            desc: string;
            badge?: string;
            beta?: boolean;
            span?: boolean;
          }[] = [
            {
              target: 'brackets',
              emoji: '🏆',
              title: 'Brackets',
              desc: 'AES-style bracket trees & matchups',
              badge: bracketCount > 0 ? `${bracketCount} ${bracketCount === 1 ? 'bracket' : 'brackets'}` : undefined,
            },
            { target: 'pools', emoji: '🏟️', title: 'Division Pool Play', desc: 'Everyone’s pools & standings' },
            { target: 'courts', emoji: '📍', title: 'Court Play', desc: 'Find teams by floor', beta: true },
            { target: 'seeds', emoji: '🔢', title: 'Starting Seeds', desc: 'Pre-tournament overall ranking' },
            {
              target: 'standings',
              emoji: '🥇',
              title: 'Final Standings',
              desc: data?.eventComplete ? 'Final results are in' : 'Posts at end of tournament',
              span: true,
            },
          ];
          return (
            <div className="space-y-4">
              {data && <HubSummary data={data} shareUrl={getShareUrl()} onOpenView={openView} />}
              <div className="grid grid-cols-2 gap-3">
                {tiles.map(t => (
                  <button
                    key={t.title}
                    onClick={() => t.target && openView(t.target)}
                    disabled={!t.target}
                    className={`text-left panel p-4 ${t.span ? 'col-span-2 flex items-center gap-3.5' : 'min-h-32 flex flex-col'} ${
                      t.target ? 'panel-hover' : 'opacity-50 cursor-default'
                    }`}
                  >
                    <div className={`monogram w-10 h-10 text-xl shrink-0 ${t.span ? '' : 'mb-2.5'}`}>
                      {t.emoji}
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-1.5">
                        <div className="heading text-sm text-fg">{t.title}</div>
                        {t.beta && (
                          <span className="text-[10px] font-bold uppercase tracking-wide text-amber-800 bg-amber-50 border border-amber-200 rounded px-1 py-0.5 leading-none">Beta</span>
                        )}
                      </div>
                      <div className="text-muted text-xs mt-1 leading-snug">{t.desc}</div>
                      {t.badge && (
                        <div className="mt-2 self-start inline-block text-[11px] font-semibold text-accent-hi bg-[#edf3fc] border border-accent/25 rounded-md px-1.5 py-0.5">
                          {t.badge}
                        </div>
                      )}
                    </div>
                    {t.span && <span className="text-muted text-sm shrink-0">→</span>}
                  </button>
                ))}
              </div>
              {data && <EventNotesCard data={data} />}
            </div>
          );
        })()}

        {view !== 'hub' && (
          <div className="flex items-center gap-2 flex-wrap">
            <button
              onClick={backToHub}
              className="btn-ghost !py-2 !px-3.5 !text-sm"
            >
              <span className="text-base leading-none">←</span>{' '}
              {view === 'tracker' && peekSource === 'pools'
                ? 'Back to Division Pool Play'
                : view === 'tracker' && peekSource === 'seeds'
                  ? 'Back to Starting Seeds'
                  : 'Home'}
            </button>
            {view === 'tracker' && peekSource && (
              <button
                onClick={() => {
                  restoreDefaultTeamIfPeeking();
                  setView('hub');
                  syncBrowserUrl({ view: 'hub' }, false);
                  window.scrollTo(0, 0);
                }}
                className="text-xs font-medium text-muted hover:text-fg px-2 py-1.5"
              >
                Home ({defaultTeamName})
              </button>
            )}
          </div>
        )}

        {view !== 'hub' && loading && !data && (
          <div className="flex items-center justify-center py-20 text-muted">
            Loading tournament data…
          </div>
        )}

        {view === 'tracker' && data && (
          <>
            {teams.length > 1 && (
              <div className="panel px-4 py-3 space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <label htmlFor="tracker-team-switcher" className="eyebrow !text-accent-hi">
                    👥 Switch Team View
                  </label>
                  <span className="text-[11px] text-faint">★ = your default team</span>
                </div>
                <div className="relative">
                  <select
                    id="tracker-team-switcher"
                    value={selectedTeam}
                    onChange={e => handleTeamChange(e.target.value)}
                    className="input pr-8 appearance-none"
                  >
                    {Object.entries(poolGroups).map(([pool, poolTeams]) => (
                      <optgroup key={pool} label={pool}>
                        {poolTeams.map(t => (
                          <option key={t.teamCode} value={t.teamCode}>
                            {sameTeam(t.teamCode, defaultTeam) ? '★ ' : ''}{t.teamName}{t.displayCode ? ` (${t.displayCode})` : ''}
                          </option>
                        ))}
                      </optgroup>
                    ))}
                  </select>
                  <div className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-muted text-xs">▼</div>
                </div>
              </div>
            )}
            <ScheduleActions data={data} shareUrl={getShareUrl()} />
            <PoolDaysSection data={data} part="primary" onScenario={setScenarioPool} />
            <BracketSection
              data={data}
              expandedRanks={expandedRanks}
              onToggleRank={rank => setExpandedRanks(prev => {
                const n = new Set(prev);
                if (n.has(rank)) n.delete(rank); else n.add(rank);
                return n;
              })}
            />
            <PoolDaysSection data={data} part="earlier" onScenario={setScenarioPool} />
            <div className="text-center text-faint text-xs pb-4 space-y-1">
              <div>{data.team} · {data.division} · Auto-refreshes every 90s</div>
              <div>{seasonLabel(data.dates)} Season</div>
            </div>
          </>
        )}

        {view === 'brackets' && data && <BracketsView data={data} />}
        {view === 'work' && data && <WorkView data={data} />}
        {view === 'standings' && data && <StandingsView data={data} />}
        {view === 'pools' && (
          <DivisionPoolsView
            divisionLoading={divisionLoading}
            divisionData={divisionData}
            selectedTeam={defaultTeam || selectedTeam}
            onOpenView={openView}
            onSelectTeam={handleSelectDivisionTeam}
          />
        )}
        {view === 'seeds' && (
          <SeedsView
            divisionLoading={divisionLoading}
            divisionData={divisionData}
            selectedTeam={defaultTeam || selectedTeam}
            onSelectTeam={handleSelectDivisionTeam}
          />
        )}
        {view === 'courts' && (
          <CourtPlayView
            courtSchedLoading={courtSchedLoading}
            courtSched={courtSched}
            data={data}
            schedDay={schedDay}
            schedCourt={schedCourt}
            onChangeDay={setSchedDay}
            onChangeCourt={setSchedCourt}
          />
        )}
      </div>

      {scenarioPool && <ScenarioModal pool={scenarioPool} onClose={() => setScenarioPool(null)} />}
    </div>
  );
}
