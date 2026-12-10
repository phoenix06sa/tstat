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
import { timeAgo } from '@/components/tracker/types';
import { ScenarioModal } from '@/components/tracker/ScenarioModal';
import { PoolDaysSection } from '@/components/tracker/PoolDaysSection';
import { BracketSection } from '@/components/tracker/BracketSection';
import { HubSummary, ScheduleActions } from '@/components/tracker/HubSummary';
import { EventNotesCard } from '@/components/tracker/EventNotesCard';
import {
  CourtPlayView,
  DivisionPoolsView,
  SeedsView,
  StandingsView,
  WorkView,
} from '@/components/tracker/DivisionViews';

const VALID_VIEWS = new Set<View>(['hub', 'tracker', 'work', 'standings', 'pools', 'seeds', 'courts']);

function parseViewParam(v: string | null): View {
  return v && VALID_VIEWS.has(v as View) ? (v as View) : 'hub';
}

export default function Home() {
  return (
    <Suspense fallback={<div className="min-h-screen bg-zinc-950 flex items-center justify-center text-zinc-400">Loading…</div>}>
      <HomeContent />
    </Suspense>
  );
}

function HomeContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const [data, setData] = useState<TournamentData | null>(null);
  const [teams, setTeams] = useState<TeamOption[]>([]);
  const [selectedTeam, setSelectedTeam] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [lastRefresh, setLastRefresh] = useState('');
  const [config, setConfig] = useState<{ eventId: string; divisionId: string; eventName: string } | null>(null);
  const [savedTournaments, setSavedTournaments] = useState<SavedTournament[]>([]);
  const [showTournamentSwitcher, setShowTournamentSwitcher] = useState(false);
  const [copied, setCopied] = useState(false);
  const [ready, setReady] = useState(false);
  const [view, setView] = useState<View>(() => parseViewParam(searchParams.get('view')));
  const [divisionData, setDivisionData] = useState<DivisionData | null>(null);
  const [divisionLoading, setDivisionLoading] = useState(false);
  const [courtSched, setCourtSched] = useState<CourtSchedule | null>(null);
  const [courtSchedLoading, setCourtSchedLoading] = useState(false);
  const [schedDay, setSchedDay] = useState('');
  const [schedCourt, setSchedCourt] = useState('');
  const courtInit = useRef(false);
  const [expandedRanks, setExpandedRanks] = useState<Set<number>>(new Set());
  const projInit = useRef(false);
  const [scenarioPool, setScenarioPool] = useState<PoolInfo | null>(null);

  useEffect(() => {
    try {
      const saved = localStorage.getItem('tracker_savedTournaments');
      if (saved) setSavedTournaments(JSON.parse(saved));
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

  useEffect(() => {
    const urlEvent = searchParams.get('event');
    const urlDivision = searchParams.get('division');
    const urlTeam = searchParams.get('team');

    if (urlEvent && urlDivision && urlTeam) {
      localStorage.setItem('tracker_eventId', urlEvent);
      localStorage.setItem('tracker_divisionId', urlDivision);
      localStorage.setItem('tracker_defaultTeam', urlTeam);
      const saved: SavedTournament[] = JSON.parse(localStorage.getItem('tracker_savedTournaments') || '[]');
      const exists = saved.some(s => s.eventId === urlEvent && s.divisionId === urlDivision && s.teamCode === urlTeam);
      if (!exists) {
        saved.push({ eventId: urlEvent, divisionId: urlDivision, eventName: '', teamCode: urlTeam, addedAt: Date.now() });
        localStorage.setItem('tracker_savedTournaments', JSON.stringify(saved));
        setSavedTournaments(saved);
      }
      setConfig({ eventId: urlEvent, divisionId: urlDivision, eventName: '' });
      setSelectedTeam(urlTeam);
      setReady(true);
      return;
    }

    const eventId = localStorage.getItem('tracker_eventId');
    const divisionId = localStorage.getItem('tracker_divisionId');
    const eventName = localStorage.getItem('tracker_eventName');
    const defaultTeam = localStorage.getItem('tracker_defaultTeam');

    if (!eventId || !divisionId) {
      router.push('/setup');
      return;
    }

    setConfig({ eventId, divisionId, eventName: eventName || 'Tournament' });
    if (defaultTeam) {
      setSelectedTeam(defaultTeam);
      setReady(true);
    } else {
      router.push('/setup');
    }
  }, [router, searchParams]);

  useEffect(() => {
    if (!config) return;
    fetch(`/api/teams?event=${config.eventId}&division=${config.divisionId}&eventName=${encodeURIComponent(config.eventName)}`)
      .then(r => r.json())
      .then(d => setTeams(d.teams || []));
  }, [config]);

  const fetchData = useCallback(async (teamCode: string) => {
    if (!config) return;
    setLoading(true);
    setError('');
    try {
      const res = await fetch(`/api/tournament?team=${teamCode}&event=${config.eventId}&division=${config.divisionId}&t=${Date.now()}`);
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
      setError(String(e));
    } finally {
      setLoading(false);
    }
  }, [config]);

  useEffect(() => { if (selectedTeam && config) fetchData(selectedTeam); }, [fetchData, selectedTeam, config]);

  const fetchDivision = useCallback(async () => {
    if (!config) return;
    setDivisionLoading(true);
    try {
      const res = await fetch(`/api/division?event=${config.eventId}&division=${config.divisionId}&t=${Date.now()}`);
      const json = await res.json();
      if (!json.error) setDivisionData(json);
    } catch { /* ignore */ } finally {
      setDivisionLoading(false);
    }
  }, [config]);

  const onDivisionView = view === 'pools' || view === 'seeds';
  useEffect(() => {
    if (onDivisionView && config && !divisionData && !divisionLoading) fetchDivision();
  }, [onDivisionView, config, divisionData, divisionLoading, fetchDivision]);
  useEffect(() => {
    if (!onDivisionView || !config) return;
    const id = setInterval(() => fetchDivision(), 90_000);
    return () => clearInterval(id);
  }, [onDivisionView, config, fetchDivision]);

  const fetchCourtSched = useCallback(async () => {
    if (!config) return;
    setCourtSchedLoading(true);
    try {
      const res = await fetch(`/api/court-schedule?event=${config.eventId}&division=${config.divisionId}&t=${Date.now()}`);
      const json = await res.json();
      if (!json.error) setCourtSched(json);
    } catch { /* ignore */ } finally {
      setCourtSchedLoading(false);
    }
  }, [config]);
  useEffect(() => {
    if (view === 'courts' && config && !courtSched && !courtSchedLoading) fetchCourtSched();
  }, [view, config, courtSched, courtSchedLoading, fetchCourtSched]);
  useEffect(() => {
    if (view !== 'courts' || !config) return;
    const id = setInterval(() => fetchCourtSched(), 90_000);
    return () => clearInterval(id);
  }, [view, config, fetchCourtSched]);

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

  function handleTeamChange(code: string) {
    setSelectedTeam(code);
    localStorage.setItem('tracker_defaultTeam', code);
    setData(null);
    projInit.current = false;
    courtInit.current = false;
  }

  function handleSelectDivisionTeam(code: string) {
    handleTeamChange(code);
    openView('tracker');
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

  function syncViewUrl(v: View, push: boolean) {
    if (typeof window === 'undefined') return;
    const url = new URL(window.location.href);
    if (v === 'hub') url.searchParams.delete('view');
    else url.searchParams.set('view', v);
    if (push) window.history.pushState({ trackerView: v }, '', url.toString());
    else window.history.replaceState({ trackerView: v }, '', url.toString());
  }

  function openView(v: View) {
    setView(v);
    syncViewUrl(v, true);
  }

  function backToHub() {
    const hasPushed = !!(window.history.state as { trackerView?: View } | null)?.trackerView;
    setView('hub');
    if (hasPushed) {
      window.history.back();
    } else {
      syncViewUrl('hub', false);
    }
  }

  useEffect(() => {
    const onPop = () => {
      const s = window.history.state as { trackerView?: View } | null;
      const fromUrl = parseViewParam(new URLSearchParams(window.location.search).get('view'));
      setView(s?.trackerView ?? fromUrl);
    };
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, []);

  function switchTournament(t: SavedTournament) {
    localStorage.setItem('tracker_eventId', t.eventId);
    localStorage.setItem('tracker_divisionId', t.divisionId);
    localStorage.setItem('tracker_eventName', t.eventName || '');
    localStorage.setItem('tracker_defaultTeam', t.teamCode);
    setConfig({ eventId: t.eventId, divisionId: t.divisionId, eventName: t.eventName || '' });
    setSelectedTeam(t.teamCode);
    setData(null);
    setDivisionData(null);
    setCourtSched(null);
    projInit.current = false;
    courtInit.current = false;
    setShowTournamentSwitcher(false);
  }

  function removeTournament(t: SavedTournament) {
    const updated = savedTournaments.filter(s => !(s.eventId === t.eventId && s.divisionId === t.divisionId && s.teamCode === t.teamCode));
    localStorage.setItem('tracker_savedTournaments', JSON.stringify(updated));
    setSavedTournaments(updated);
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

  if (!ready) {
    return <div className="min-h-screen bg-zinc-950 flex items-center justify-center text-zinc-400">Loading…</div>;
  }

  return (
    <div className="min-h-screen bg-zinc-950 text-zinc-100 font-sans">
      {/* Compact Sticky Top Bar — keeps team + quick actions accessible without hogging mobile height */}
      <div className="bg-zinc-900/95 backdrop-blur border-b border-zinc-800 px-4 py-2.5 sticky top-0 z-10">
        <div className="max-w-2xl mx-auto">
          <div className="flex items-center justify-between gap-2">
            <div className="flex-1 min-w-0">
              <div className="font-bold text-white text-base sm:text-lg leading-tight truncate">
                {data?.team || 'Loading…'}
              </div>
              <div className="text-zinc-400 text-xs truncate">
                {data?.poolName || config?.eventName || ''}
                {lastRefresh ? ` · ${timeAgo(lastRefresh)}` : ''}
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
                className={`text-sm px-2.5 sm:px-3 py-1.5 rounded-lg transition-colors shrink-0 ${copied ? 'bg-emerald-800 text-emerald-200' : 'bg-zinc-800 hover:bg-zinc-700'}`}
                title="Copy share link"
              >
                {copied ? '✓' : '🔗'}
              </button>
              <button
                onClick={() => setShowTournamentSwitcher(!showTournamentSwitcher)}
                className={`text-sm px-2.5 sm:px-3 py-1.5 rounded-lg transition-colors shrink-0 ${showTournamentSwitcher ? 'bg-yellow-900/50 text-yellow-200' : 'bg-zinc-800 hover:bg-zinc-700'}`}
                title="Switch tournament or team"
              >
                📋
              </button>
              <button
                onClick={handleReconfigure}
                className="bg-zinc-800 hover:bg-zinc-700 text-sm px-2.5 sm:px-3 py-1.5 rounded-lg transition-colors shrink-0"
                title="Configure event"
              >
                ⚙
              </button>
              <button
                onClick={() => fetchData(selectedTeam)}
                disabled={loading}
                className="bg-zinc-800 hover:bg-zinc-700 disabled:opacity-40 text-sm px-2.5 sm:px-3 py-1.5 rounded-lg flex items-center gap-1.5 transition-colors shrink-0"
                title="Refresh"
              >
                <span className={loading ? 'animate-spin inline-block' : ''}>↻</span>
                <span className="hidden sm:inline">{loading ? 'Loading…' : 'Refresh'}</span>
              </button>
            </div>
          </div>

          {showTournamentSwitcher && (
            <div className="mt-2.5 bg-zinc-800 border border-zinc-700 rounded-xl p-3 space-y-2">
              <div className="text-xs text-zinc-400 font-semibold uppercase tracking-wider mb-2">Saved Tournaments</div>
              {savedTournaments.map((t, i) => {
                const isCurrent = t.eventId === config?.eventId && t.divisionId === config?.divisionId && t.teamCode === selectedTeam;
                return (
                  <div key={i} className={`flex items-center justify-between p-2 rounded-lg ${isCurrent ? 'bg-yellow-900/30 border border-yellow-800/50' : 'bg-zinc-900 hover:bg-zinc-700'}`}>
                    <button
                      onClick={() => !isCurrent && switchTournament(t)}
                      className="flex-1 text-left"
                      disabled={isCurrent}
                    >
                      <div className={`text-sm font-medium ${isCurrent ? 'text-yellow-300' : 'text-zinc-200'}`}>
                        {t.eventName || `Event ${t.eventId.slice(0, 8)}…`}
                      </div>
                      <div className="text-xs text-zinc-400">
                        {t.teamName || t.teamCode}
                      </div>
                    </button>
                    {!isCurrent && (
                      <button onClick={() => removeTournament(t)} className="text-zinc-500 hover:text-red-400 text-xs ml-2 px-2">✕</button>
                    )}
                  </div>
                );
              })}
              {config?.eventId && (
                <button
                  onClick={handleTrackAnotherTeamInEvent}
                  className="w-full text-center text-xs text-yellow-300 hover:text-yellow-200 bg-yellow-950/30 py-2 border border-yellow-800/50 rounded-lg"
                >
                  + Track another team in this event
                </button>
              )}
              <button
                onClick={handleReconfigure}
                className="w-full text-center text-xs text-zinc-400 hover:text-zinc-200 py-2 border border-dashed border-zinc-700 rounded-lg"
              >
                + Add another tournament
              </button>
            </div>
          )}
        </div>
      </div>

      {/* Scrollable Event Context + Division Team Switcher */}
      <div className="bg-zinc-900/50 border-b border-zinc-800/80 px-4 py-3">
        <div className="max-w-2xl mx-auto space-y-2.5">
          {data && (
            <div>
              <div className="font-semibold text-white text-sm">{data.event}</div>
              <div className="text-zinc-400 text-xs">
                {[data.venue, data.dates, data.division ? `${data.division} Division` : ''].filter(Boolean).join(' · ')}
              </div>
            </div>
          )}

          {teams.length > 0 && (
            <div className="relative">
              <select
                value={selectedTeam}
                onChange={e => handleTeamChange(e.target.value)}
                className="w-full bg-zinc-800 border border-zinc-700 text-zinc-100 text-sm rounded-lg px-3 py-2 pr-8 appearance-none focus:outline-none focus:border-yellow-500"
              >
                {Object.entries(poolGroups).map(([pool, poolTeams]) => (
                  <optgroup key={pool} label={pool}>
                    {poolTeams.map(t => (
                      <option key={t.teamCode} value={t.teamCode}>
                        {t.teamName}{t.displayCode ? ` (${t.displayCode})` : ''}
                      </option>
                    ))}
                  </optgroup>
                ))}
              </select>
              <div className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-zinc-400 text-xs">▼</div>
            </div>
          )}
        </div>
      </div>

      <div className="max-w-2xl mx-auto px-4 py-6 space-y-6">
        {error && (
          <div className="bg-red-950 border border-red-800 rounded-xl p-4 text-red-300 text-sm">{error}</div>
        )}

        {view === 'hub' && (() => {
          const upcomingWork = data?.workAssignments.length || 0;
          const tiles: { target: View | null; emoji: string; title: string; desc: string; badge?: string; beta?: boolean }[] = [
            { target: 'tracker', emoji: '🏐', title: 'Live Tracker', desc: 'Your team: matches & bracket path' },
            { target: 'pools', emoji: '🏟️', title: 'Division Pool Play', desc: 'Everyone’s pools & standings' },
            { target: 'courts', emoji: '📍', title: 'Court Play', desc: 'Find teams by floor', beta: true },
            { target: 'work', emoji: '🧹', title: 'Work Schedule', desc: 'When & where your team reffs', badge: upcomingWork ? `${upcomingWork} upcoming` : undefined },
            { target: 'seeds', emoji: '🔢', title: 'Starting Seeds', desc: 'Pre-tournament overall ranking' },
            { target: 'standings', emoji: '🏆', title: 'Final Standings', desc: data?.eventComplete ? 'Final results are in' : 'Posts at end of tournament' },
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
                    className={`text-left bg-zinc-900 rounded-xl border border-zinc-700 p-4 min-h-32 flex flex-col transition-colors ${t.target ? 'hover:bg-zinc-800 hover:border-zinc-600' : 'opacity-50 cursor-default'}`}
                  >
                    <div className="text-3xl mb-2">{t.emoji}</div>
                    <div className="flex items-center gap-1.5">
                      <div className="font-semibold text-white text-sm">{t.title}</div>
                      {t.beta && (
                        <span className="text-[10px] font-bold uppercase tracking-wide text-amber-300 bg-amber-900/40 border border-amber-700/50 rounded px-1 py-0.5 leading-none">Beta</span>
                      )}
                    </div>
                    <div className="text-zinc-400 text-xs mt-0.5 flex-1">{t.desc}</div>
                    {t.badge && (
                      <div className="mt-2 self-start inline-block text-[11px] font-semibold text-yellow-300 bg-yellow-900/40 border border-yellow-800/50 rounded px-1.5 py-0.5">
                        {t.badge}
                      </div>
                    )}
                  </button>
                ))}
              </div>
              {data && <EventNotesCard data={data} />}
            </div>
          );
        })()}

        {view !== 'hub' && (
          <button
            onClick={backToHub}
            className="inline-flex items-center gap-1.5 text-sm font-semibold text-zinc-100 bg-zinc-800 hover:bg-zinc-700 border border-zinc-600 rounded-lg px-3.5 py-2 transition-colors shadow-sm"
          >
            <span className="text-base leading-none">←</span> Home
          </button>
        )}

        {view !== 'hub' && loading && !data && (
          <div className="flex items-center justify-center py-20 text-zinc-400">
            Loading tournament data…
          </div>
        )}

        {view === 'tracker' && data && (
          <>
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
            <div className="text-center text-zinc-500 text-xs pb-4 space-y-2">
              <div>{data.team} · {data.division} · Auto-refreshes every 90s</div>
            </div>
          </>
        )}

        {view === 'work' && data && <WorkView data={data} />}
        {view === 'standings' && data && <StandingsView data={data} />}
        {view === 'pools' && (
          <DivisionPoolsView
            divisionLoading={divisionLoading}
            divisionData={divisionData}
            selectedTeam={selectedTeam}
            onOpenView={openView}
            onSelectTeam={handleSelectDivisionTeam}
          />
        )}
        {view === 'seeds' && (
          <SeedsView
            divisionLoading={divisionLoading}
            divisionData={divisionData}
            selectedTeam={selectedTeam}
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
