'use client';

import { Suspense, useEffect, useRef, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';

interface TeamOption {
  // teamCode is the team's *identity* — its AES TeamCode, or its TeamId for
  // events (high school) that don't issue codes. displayCode is what we print,
  // and is empty for those events.
  teamId: string; teamName: string; teamCode: string; displayCode?: string; club: string; pool: string;
}
interface EventResult {
  eventId: string; numericId: number; name: string;
  startDate: string; endDate: string; location: string; isPast: boolean;
}
interface DivisionOption { id: string; name: string }
interface CrossDivisionTeam extends TeamOption { divisionId: string; divisionName: string }

// "Jun 13–14, 2026" / "Jun 13, 2026" from two ISO dates
function fmtRange(start: string, end: string): string {
  const opts: Intl.DateTimeFormatOptions = { month: 'short', day: 'numeric' };
  const s = start ? new Date(start.split('T')[0] + 'T12:00:00') : null;
  const e = end ? new Date(end.split('T')[0] + 'T12:00:00') : null;
  if (!s) return '';
  const year = (e || s).getFullYear();
  if (!e || s.getTime() === e.getTime()) return `${s.toLocaleDateString('en-US', opts)}, ${year}`;
  return `${s.toLocaleDateString('en-US', opts)} – ${e.toLocaleDateString('en-US', opts)}, ${year}`;
}

export default function SetupPage() {
  return (
    <Suspense fallback={<div className="min-h-screen season-canvas flex items-center justify-center text-slate-400">Loading…</div>}>
      <SetupPageContent />
    </Suspense>
  );
}

function SetupPageContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const preselectedEventInit = useRef(false);
  const [eventUrl, setEventUrl] = useState('');
  const [eventId, setEventId] = useState('');
  const [divisionId, setDivisionId] = useState('');
  const [eventName, setEventName] = useState('');
  const [teams, setTeams] = useState<TeamOption[]>([]);
  const [selectedTeam, setSelectedTeam] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [step, setStep] = useState<'event' | 'division' | 'team' | 'done'>('event');

  // Search state
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<EventResult[]>([]);
  const [searching, setSearching] = useState(false);
  const [showUrl, setShowUrl] = useState(false);

  // Division state
  const [divisions, setDivisions] = useState<DivisionOption[]>([]);

  // "Search by team across all divisions" state (for when you don't know which
  // division a team is in — e.g. tracking a friend's team)
  const [teamSearchMode, setTeamSearchMode] = useState(false);
  const [allTeams, setAllTeams] = useState<CrossDivisionTeam[]>([]);
  const [loadingAllTeams, setLoadingAllTeams] = useState(false);
  const [teamQuery, setTeamQuery] = useState('');

  // Debounced tournament search
  useEffect(() => {
    const q = query.trim();
    if (q.length < 2) { setResults([]); setSearching(false); return; }
    let cancelled = false;
    setSearching(true);
    const t = setTimeout(async () => {
      try {
        const res = await fetch(`/api/events?q=${encodeURIComponent(q)}`);
        const json = await res.json();
        if (!cancelled) setResults(json.events || []);
      } catch {
        if (!cancelled) setResults([]);
      } finally {
        if (!cancelled) setSearching(false);
      }
    }, 300);
    return () => { cancelled = true; clearTimeout(t); };
  }, [query]);

  // Encode a numeric AES event id (e.g. 46742 from advancedeventsystems.com/events/46742)
  // into the token the results API expects ("PTAwMDAwNDY3NDI90").
  const encodeNumericEventId = (numericId: string) =>
    btoa(`=${numericId.padStart(10, '0')}=`) + '0';

  const parseEventUrl = (url: string): { eventId: string; divisionId?: string } | null => {
    try {
      const pathParts = new URL(url.trim()).pathname.split('/').filter(Boolean);
      const eventIndex = pathParts.indexOf('event');
      if (eventIndex >= 0 && eventIndex + 1 < pathParts.length) {
        const divisionsIndex = pathParts.indexOf('divisions');
        const divisionId = divisionsIndex >= 0 && divisionsIndex + 1 < pathParts.length
          ? pathParts[divisionsIndex + 1]
          : undefined;
        return { eventId: pathParts[eventIndex + 1], divisionId };
      }
      // Public event page: https://www.advancedeventsystems.com/events/46742
      const eventsIndex = pathParts.indexOf('events');
      if (eventsIndex >= 0 && eventsIndex + 1 < pathParts.length && /^\d+$/.test(pathParts[eventsIndex + 1])) {
        return { eventId: encodeNumericEventId(pathParts[eventsIndex + 1]) };
      }
      return null;
    } catch {
      return null;
    }
  };

  // Load teams for a chosen event + division, then advance to team selection
  const loadTeams = async (evId: string, divId: string) => {
    setLoading(true);
    setError('');
    const timeoutWarning = setTimeout(() => {
      setError('Taking longer than expected… the event schedule may not be published yet, or AES is slow.');
    }, 15000);
    try {
      const res = await fetch(`/api/teams?event=${evId}&division=${divId}`);
      clearTimeout(timeoutWarning);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const json = await res.json();
      if (json.error) throw new Error(json.error);
      if (!json.teams || json.teams.length === 0) {
        setError('No teams found. The schedule may not be published yet.');
        return;
      }
      setTeams(json.teams);
      setEventName(json.event || eventName);
      setStep('team');
    } catch (e) {
      clearTimeout(timeoutWarning);
      setError(String(e));
    } finally {
      setLoading(false);
    }
  };

  // From the paste-a-URL field
  const continueFromUrl = async () => {
    const parsed = parseEventUrl(eventUrl);
    if (!parsed) {
      setError('Invalid URL. Paste an AES event link like https://www.advancedeventsystems.com/events/46742 or a results URL.');
      return;
    }
    if (parsed.divisionId) {
      setEventId(parsed.eventId);
      setDivisionId(parsed.divisionId);
      loadTeams(parsed.eventId, parsed.divisionId);
      return;
    }
    // Event-only URL (no division yet) — fetch divisions and open team search
    await pickEvent({
      eventId: parsed.eventId,
      numericId: 0,
      name: '',
      startDate: '',
      endDate: '',
      location: '',
      isPast: false,
    });
  };

  // Load every team across all divisions for the chosen event, so a team can
  // be found by name without knowing its division first.
  // Load every team across all divisions (for the by-name search). Takes the
  // event id explicitly so it can run right after picking an event, before the
  // eventId state has settled.
  const loadAllTeams = async (evId: string) => {
    if (!evId) return;
    setLoadingAllTeams(true);
    try {
      const res = await fetch(`/api/event-teams?event=${evId}`);
      const json = await res.json();
      if (json.error) throw new Error(json.error);
      setAllTeams(json.teams || []);
    } catch (e) {
      setError(String(e));
    } finally {
      setLoadingAllTeams(false);
    }
  };

  // Switch the division step to the by-name team search.
  const enterTeamSearch = () => {
    setTeamSearchMode(true);
    setError('');
    if (allTeams.length === 0) loadAllTeams(eventId);
  };

  // Pick a team from the cross-division search: lock in its division and team,
  // then go to the confirm/team step with that division's teams loaded.
  const pickTeamAcrossDivisions = (t: CrossDivisionTeam) => {
    setTeams(allTeams.filter(x => x.divisionId === t.divisionId));
    setDivisionId(t.divisionId);
    setSelectedTeam(t.teamCode);
    setTeamSearchMode(false);
    setError('');
    setStep('team');
  };

  // From a search result: load the event's divisions, then pick one
  const pickEvent = async (ev: EventResult) => {
    setEventId(ev.eventId);
    setEventName(ev.name);
    setDivisionId('');
    setError('');
    // New event — drop any cross-division teams cached for the previous one
    setAllTeams([]);
    setTeamSearchMode(false);
    setTeamQuery('');
    setLoading(true);
    try {
      const res = await fetch(`/api/event-info?event=${ev.eventId}`);
      const json = await res.json();
      if (!res.ok || json.error) {
        setError(json.error || `Event not found (HTTP ${res.status})`);
        return;
      }
      if (json.name) setEventName(json.name);
      const divs: DivisionOption[] = json.divisions || [];
      if (divs.length === 0) {
        setError('No divisions published for this event yet.');
        return;
      }
      setDivisions(divs);
      if (divs.length === 1) {
        setDivisionId(divs[0].id);
        await loadTeams(ev.eventId, divs[0].id);
      } else {
        // Team-name search is the primary path — open it by default and start
        // loading the cross-division team list.
        setTeamSearchMode(true);
        setStep('division');
        loadAllTeams(ev.eventId);
      }
    } catch (e) {
      setError(String(e));
    } finally {
      setLoading(false);
    }
  };

  // Load existing config (so the URL field is prefilled if reconfiguring),
  // or auto-open team search if launched with ?event=… ("Track another team in this event")
  useEffect(() => {
    const paramEvent = searchParams.get('event');
    const paramName = searchParams.get('eventName') || '';
    if (paramEvent && !preselectedEventInit.current) {
      preselectedEventInit.current = true;
      void pickEvent({
        eventId: paramEvent,
        numericId: 0,
        name: paramName,
        startDate: '',
        endDate: '',
        location: '',
        isPast: false,
      });
      return;
    }
    const savedEventId = localStorage.getItem('tracker_eventId');
    const savedDivisionId = localStorage.getItem('tracker_divisionId');
    if (savedEventId && savedDivisionId) {
      setEventUrl(`https://results.advancedeventsystems.com/event/${savedEventId}/divisions/${savedDivisionId}/overview`);
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [searchParams]);

  const handleSave = () => {
    localStorage.removeItem('tracker_defaultTeam');
    localStorage.setItem('tracker_eventId', eventId);
    localStorage.setItem('tracker_divisionId', divisionId);
    localStorage.setItem('tracker_eventName', eventName);
    if (selectedTeam) {
      localStorage.setItem('tracker_defaultTeam', selectedTeam);
      const saved = JSON.parse(localStorage.getItem('tracker_savedTournaments') || '[]');
      const exists = saved.some((s: { eventId: string; divisionId: string; teamCode: string }) =>
        s.eventId === eventId && s.divisionId === divisionId && s.teamCode === selectedTeam);
      if (!exists) {
        const teamObj = teams.find(t => t.teamCode === selectedTeam);
        saved.push({ eventId, divisionId, eventName, teamCode: selectedTeam, teamName: teamObj?.teamName || '', addedAt: Date.now() });
        localStorage.setItem('tracker_savedTournaments', JSON.stringify(saved));
      }
    }
    setStep('done');
    setTimeout(() => router.push('/'), 1000);
  };

  const handleSkipTeam = () => {
    localStorage.removeItem('tracker_defaultTeam');
    localStorage.setItem('tracker_eventId', eventId);
    localStorage.setItem('tracker_divisionId', divisionId);
    localStorage.setItem('tracker_eventName', eventName);
    setStep('done');
    setTimeout(() => router.push('/'), 1000);
  };

  return (
    <div className="min-h-screen season-canvas text-slate-100 font-sans flex items-center justify-center p-4">
      <div className="max-w-md w-full">
        <div className="bg-slate-900/90 rounded-2xl border border-slate-800/90 ring-1 ring-white/[0.04] shadow-2xl shadow-black/40 overflow-hidden">
          <div className="h-[2px] w-full bg-gradient-to-r from-sky-500 via-cyan-400 to-amber-400" />
          <div className="p-6 space-y-6">
          <div>
            <div className="inline-flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-wider text-sky-300 bg-sky-500/15 border border-sky-500/30 rounded-full px-2.5 py-0.5 mb-2">
              2026–27 Season
            </div>
            <h1 className="text-2xl font-bold text-white mb-1">Tournament Tracker Setup</h1>
            <p className="text-slate-400 text-sm">Search for your tournament, or paste its AES link</p>
          </div>

          {step === 'event' && (
            <div className="space-y-4">
              <div>
                <label className="block text-sm font-medium text-slate-300 mb-2">
                  Search tournaments
                </label>
                <input
                  type="text"
                  value={query}
                  onChange={e => setQuery(e.target.value)}
                  placeholder="e.g. South Texas Power League"
                  autoFocus
                  className="w-full bg-slate-800/80 border border-slate-700/80 text-slate-100 text-sm rounded-xl px-4 py-3 focus:outline-none focus:border-sky-500 placeholder-slate-500"
                />
              </div>

              {/* Results */}
              {query.trim().length >= 2 && (
                <div className="space-y-2 max-h-80 overflow-y-auto">
                  {searching && results.length === 0 && (
                    <div className="text-slate-500 text-sm py-2 text-center">Searching…</div>
                  )}
                  {!searching && results.length === 0 && (
                    <div className="text-slate-500 text-sm py-2 text-center">No tournaments found</div>
                  )}
                  {results.map(ev => (
                    <button
                      key={ev.eventId}
                      onClick={() => pickEvent(ev)}
                      disabled={loading}
                      className="w-full text-left bg-slate-800/70 hover:bg-slate-800 active:scale-[0.99] disabled:opacity-50 border border-slate-700/70 rounded-xl px-4 py-3 transition-all"
                    >
                      <div className="text-sm font-medium text-slate-100">{ev.name}</div>
                      <div className="text-xs text-slate-400 mt-0.5">
                        {fmtRange(ev.startDate, ev.endDate)}
                        {ev.location ? ` · ${ev.location}` : ''}
                        {ev.isPast ? ' · past' : ''}
                      </div>
                    </button>
                  ))}
                </div>
              )}

              {error && (
                <div className="bg-rose-950/60 border border-rose-500/40 rounded-xl p-3 text-rose-200 text-sm">{error}</div>
              )}

              {/* Paste-a-URL fallback */}
              <div className="pt-2 border-t border-slate-800">
                {!showUrl ? (
                  <button
                    onClick={() => setShowUrl(true)}
                    className="text-slate-400 hover:text-slate-200 text-sm"
                  >
                    Or paste an AES event URL →
                  </button>
                ) : (
                  <div className="space-y-2">
                    <label className="block text-sm font-medium text-slate-300">Event URL</label>
                    <input
                      type="text"
                      value={eventUrl}
                      onChange={e => setEventUrl(e.target.value)}
                      placeholder="https://www.advancedeventsystems.com/events/46742"
                      className="w-full bg-slate-800/80 border border-slate-700/80 text-slate-100 text-sm rounded-xl px-4 py-3 focus:outline-none focus:border-sky-500 placeholder-slate-500"
                    />
                    <button
                      onClick={continueFromUrl}
                      disabled={loading || !eventUrl}
                      className="w-full bg-sky-600 hover:bg-sky-500 active:scale-[0.99] disabled:bg-slate-800 disabled:text-slate-500 text-white font-semibold py-3 rounded-xl transition-all"
                    >
                      {loading ? 'Loading…' : 'Continue'}
                    </button>
                  </div>
                )}
              </div>
            </div>
          )}

          {step === 'division' && (
            <div className="space-y-4">
              <div className="text-sm text-slate-400 bg-slate-800/70 border border-slate-700/70 rounded-xl p-3">
                <div className="font-medium text-slate-100">{eventName}</div>
                <div className="text-xs text-slate-400">{divisions.length} divisions</div>
              </div>

              {!teamSearchMode ? (
                <>
                  <div>
                    <label className="block text-sm font-medium text-slate-300 mb-2">Division</label>
                    <select
                      value={divisionId}
                      onChange={e => setDivisionId(e.target.value)}
                      className="w-full bg-slate-800/80 border border-slate-700/80 text-slate-100 text-sm rounded-xl px-4 py-3 focus:outline-none focus:border-sky-500"
                    >
                      <option value="">-- Select a division --</option>
                      {divisions.map(d => (
                        <option key={d.id} value={d.id}>{d.name}</option>
                      ))}
                    </select>
                  </div>

                  {error && (
                    <div className="bg-rose-950/60 border border-rose-500/40 rounded-xl p-3 text-rose-200 text-sm">{error}</div>
                  )}

                  <button
                    onClick={() => divisionId && loadTeams(eventId, divisionId)}
                    disabled={loading || !divisionId}
                    className="w-full bg-sky-600 hover:bg-sky-500 active:scale-[0.99] disabled:bg-slate-800 disabled:text-slate-500 text-white font-semibold py-3 rounded-xl transition-all"
                  >
                    {loading ? 'Loading teams…' : 'Continue'}
                  </button>

                  <div className="pt-2 border-t border-slate-800">
                    <button
                      onClick={enterTeamSearch}
                      className="text-slate-400 hover:text-slate-200 text-sm"
                    >
                      Don&apos;t know the division? Search by team name →
                    </button>
                  </div>
                </>
              ) : (
                <>
                  <div>
                    <label className="block text-base font-bold text-white mb-1">Search for your team</label>
                    <p className="text-xs text-slate-400 mb-2">
                      Type a team name — we search all {divisions.length} divisions and pick the right one for you.
                    </p>
                    <input
                      type="text"
                      value={teamQuery}
                      onChange={e => setTeamQuery(e.target.value)}
                      placeholder="e.g. Austin Select 15-1"
                      autoFocus
                      className="w-full bg-slate-800/80 border border-slate-700/80 text-slate-100 text-sm rounded-xl px-4 py-3 focus:outline-none focus:border-sky-500 placeholder-slate-500"
                    />
                  </div>

                  {error && (
                    <div className="bg-rose-950/60 border border-rose-500/40 rounded-xl p-3 text-rose-200 text-sm">{error}</div>
                  )}

                  {loadingAllTeams ? (
                    <div className="text-slate-400 text-sm py-2 text-center">
                      Loading teams across {divisions.length} divisions…
                    </div>
                  ) : teamQuery.trim().length >= 2 && (() => {
                    const q = teamQuery.trim().toLowerCase();
                    const matches = allTeams
                      .filter(t => (t.teamName || '').toLowerCase().includes(q) || (t.club || '').toLowerCase().includes(q))
                      .slice(0, 40);
                    if (matches.length === 0) {
                      return <div className="text-slate-500 text-sm py-2 text-center">No teams match “{teamQuery.trim()}”</div>;
                    }
                    return (
                      <div className="space-y-2 max-h-80 overflow-y-auto">
                        {matches.map(t => (
                          <button
                            key={`${t.divisionId}-${t.teamCode}`}
                            onClick={() => pickTeamAcrossDivisions(t)}
                            className="w-full text-left bg-slate-800/70 hover:bg-slate-800 active:scale-[0.99] border border-slate-700/70 rounded-xl px-4 py-3 transition-all"
                          >
                            <div className="text-sm font-medium text-slate-100">{t.teamName}</div>
                            <div className="text-xs text-slate-400 mt-0.5">{t.divisionName}{t.displayCode ? ` · ${t.displayCode}` : ''}</div>
                          </button>
                        ))}
                      </div>
                    );
                  })()}

                  <div className="pt-2 border-t border-slate-800">
                    <button
                      onClick={() => { setTeamSearchMode(false); setError(''); }}
                      className="text-slate-400 hover:text-slate-200 text-sm"
                    >
                      ← Pick a division from the list instead
                    </button>
                  </div>
                </>
              )}

              <button
                onClick={() => { setStep('event'); setTeamSearchMode(false); setError(''); }}
                className="w-full text-slate-400 hover:text-slate-200 text-sm py-2"
              >
                ← Back to search
              </button>
            </div>
          )}

          {step === 'team' && (
            <div className="space-y-4">
              <div>
                <label className="block text-sm font-medium text-slate-300 mb-2">
                  Default Team
                </label>
                <select
                  value={selectedTeam}
                  onChange={e => setSelectedTeam(e.target.value)}
                  className="w-full bg-slate-800/80 border border-slate-700/80 text-slate-100 text-sm rounded-xl px-4 py-3 focus:outline-none focus:border-sky-500"
                >
                  <option value="">-- Select a team (optional) --</option>
                  {teams.map(t => (
                    <option key={t.teamCode} value={t.teamCode}>
                      {t.teamName}{t.displayCode ? ` (${t.displayCode})` : ''}{t.pool ? ` - ${t.pool}` : ''}
                    </option>
                  ))}
                </select>
                <p className="text-xs text-slate-500 mt-1">
                  This team will be selected by default on the tracker
                </p>
              </div>

              <div className="text-sm text-slate-400 bg-slate-800/70 border border-slate-700/70 rounded-xl p-3">
                <div className="font-medium text-slate-100 mb-1">Event: {eventName}</div>
                <div className="text-xs">{teams.length} teams found</div>
              </div>

              <button
                onClick={handleSave}
                disabled={!selectedTeam}
                className="w-full bg-sky-600 hover:bg-sky-500 active:scale-[0.99] disabled:bg-slate-800 disabled:text-slate-500 text-white font-semibold py-3 rounded-xl transition-all"
              >
                Save & Continue
              </button>

              <button
                onClick={handleSkipTeam}
                className="w-full bg-slate-800 hover:bg-slate-700 text-slate-300 font-medium py-3 rounded-xl transition-colors"
              >
                Skip (select team later)
              </button>

              <button
                onClick={() => { setStep(divisions.length > 1 ? 'division' : 'event'); setError(''); }}
                className="w-full text-slate-400 hover:text-slate-200 text-sm py-2"
              >
                ← Back
              </button>
            </div>
          )}

          {step === 'done' && (
            <div className="text-center py-8">
              <div className="text-4xl mb-4 text-emerald-400">✓</div>
              <div className="text-lg font-medium text-white mb-2">Configuration Saved</div>
              <div className="text-slate-400 text-sm">Redirecting to tracker…</div>
            </div>
          )}
          </div>
        </div>

        <div className="mt-4 text-center">
          <button
            onClick={() => router.push('/')}
            className="text-slate-500 hover:text-slate-300 text-sm underline"
          >
            Cancel
          </button>
        </div>
      </div>
    </div>
  );
}
