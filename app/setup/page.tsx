'use client';

import { Suspense, useEffect, useRef, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';

interface TeamOption {
  // teamCode is the team's *identity* — its AES TeamCode, or its TeamId for
  // events (high school) that don't issue codes. displayCode is what we print,
  // and is empty for those events.
  teamId: string; teamName: string; teamCode: string; displayCode?: string; club: string; pool: string;
}
type EventSource = 'aes' | 'otto';

interface EventResult {
  eventId: string; numericId: number; name: string;
  startDate: string; endDate: string; location: string; isPast: boolean;
  source?: EventSource;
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
    <Suspense fallback={<div className="min-h-screen tf-canvas flex items-center justify-center text-muted">Loading…</div>}>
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
  const [source, setSource] = useState<EventSource>('aes');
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
        const res = await fetch(`/api/events?source=${source}&q=${encodeURIComponent(q)}`);
        const json = await res.json();
        if (!cancelled) setResults(json.events || []);
      } catch {
        if (!cancelled) setResults([]);
      } finally {
        if (!cancelled) setSearching(false);
      }
    }, 300);
    return () => { cancelled = true; clearTimeout(t); };
  }, [query, source]);

  // Encode a numeric AES event id (e.g. 46742 from advancedeventsystems.com/events/46742)
  // into the token the results API expects ("PTAwMDAwNDY3NDI90").
  const encodeNumericEventId = (numericId: string) =>
    btoa(`=${numericId.padStart(10, '0')}=`) + '0';

  const parseEventUrl = (url: string): { eventId: string; divisionId?: string } | null => {
    try {
      const parsed = new URL(url.trim());
      const host = parsed.hostname.toLowerCase();
      const pathParts = parsed.pathname.split('/').filter(Boolean);

      // OTTO Event / SportWrench URLs:
      //   https://ottoevent.ai/event/270045
      //   https://events.ottoevent.ai/event/c6aa1824a
      //   https://events.ottoevent.ai/event/c6aa1824a/divisions/32098/...
      if (host.includes('ottoevent.ai') || host.includes('sportwrench.com')) {
        const eventIndex = pathParts.indexOf('event');
        const eventsIndex = pathParts.indexOf('events');
        const idx = eventIndex >= 0 ? eventIndex : eventsIndex;
        if (idx >= 0 && idx + 1 < pathParts.length) {
          const rawId = pathParts[idx + 1];
          const divisionsIndex = pathParts.indexOf('divisions');
          const divisionId = divisionsIndex >= 0 && divisionsIndex + 1 < pathParts.length
            ? pathParts[divisionsIndex + 1]
            : undefined;
          return { eventId: `otto:${rawId}`, divisionId };
        }
        return null;
      }

      // AES results URL: https://results.advancedeventsystems.com/event/{token}/divisions/{id}/...
      const eventIndex = pathParts.indexOf('event');
      if (eventIndex >= 0 && eventIndex + 1 < pathParts.length) {
        const divisionsIndex = pathParts.indexOf('divisions');
        const divisionId = divisionsIndex >= 0 && divisionsIndex + 1 < pathParts.length
          ? pathParts[divisionsIndex + 1]
          : undefined;
        return { eventId: pathParts[eventIndex + 1], divisionId };
      }
      // AES public event page: https://www.advancedeventsystems.com/events/46742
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
      setError('Taking longer than expected… the event schedule may not be published yet, or the event service is slow.');
    }, 15000);
    try {
      const res = await fetch(`/api/teams?event=${encodeURIComponent(evId)}&division=${encodeURIComponent(divId)}`);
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
      setError('Invalid URL. Paste an AES link (advancedeventsystems.com/events/…) or an OTTO Event link (ottoevent.ai/event/…).');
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
      const res = await fetch(`/api/event-teams?event=${encodeURIComponent(evId)}`);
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
      const res = await fetch(`/api/event-info?event=${encodeURIComponent(ev.eventId)}`);
      const json = await res.json();
      if (!res.ok || json.error) {
        setError(json.error || `Event not found (HTTP ${res.status})`);
        return;
      }
      const canonicalId: string = json.canonicalEventId || ev.eventId;
      setEventId(canonicalId);
      if (json.name) setEventName(json.name);
      const divs: DivisionOption[] = json.divisions || [];
      if (divs.length === 0) {
        setError('No divisions published for this event yet.');
        return;
      }
      setDivisions(divs);
      if (divs.length === 1) {
        setDivisionId(divs[0].id);
        await loadTeams(canonicalId, divs[0].id);
      } else {
        // Team-name search is the primary path — open it by default and start
        // loading the cross-division team list.
        setTeamSearchMode(true);
        setStep('division');
        loadAllTeams(canonicalId);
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
      if (savedEventId.startsWith('otto:')) {
        setSource('otto');
        setEventUrl(`https://events.ottoevent.ai/event/${savedEventId.slice(5)}`);
      } else {
        setEventUrl(`https://results.advancedeventsystems.com/event/${savedEventId}/divisions/${savedDivisionId}/overview`);
      }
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
    <div className="min-h-screen tf-canvas text-fg font-sans flex items-center justify-center px-4 pt-8 pb-6">
      <div className="max-w-md w-full">
        <div className="panel overflow-hidden">
          <div className="h-[3px] w-full bg-accent" />
          <div className="p-6 space-y-6">
          <div>
            <div className="flex items-center gap-2.5 mb-3">
              <span className="monogram h-8 w-8 text-sm">TS</span>
              <span className="eyebrow !text-accent-hi">2026–27 Season</span>
            </div>
            <h1 className="heading text-2xl text-fg mb-1">Tournament Tracker Setup</h1>
            <p className="text-muted text-sm">Choose your event service, search for a tournament, or paste its link</p>
          </div>

          {step === 'event' && (
            <div className="space-y-4">
              {/* Event service selector */}
              <div>
                <label className="block text-xs font-semibold uppercase tracking-wider text-muted mb-1.5">
                  Event service
                </label>
                <div className="grid grid-cols-2 gap-1.5 bg-ink border border-line rounded-xl p-1">
                  <button
                    type="button"
                    onClick={() => { setSource('aes'); setResults([]); setError(''); }}
                    className={`rounded-lg px-3 py-2 text-left transition-all ${
                      source === 'aes'
                        ? 'bg-panel text-accent-hi border border-accent/30 shadow-xs'
                        : 'text-muted hover:text-fg border border-transparent'
                    }`}
                  >
                    <div className="text-sm font-semibold leading-tight">AES</div>
                    <div className="text-[11px] text-faint leading-tight mt-0.5">Advanced Event Systems</div>
                  </button>
                  <button
                    type="button"
                    onClick={() => { setSource('otto'); setResults([]); setError(''); }}
                    className={`rounded-lg px-3 py-2 text-left transition-all ${
                      source === 'otto'
                        ? 'bg-panel text-accent-hi border border-accent/30 shadow-xs'
                        : 'text-muted hover:text-fg border border-transparent'
                    }`}
                  >
                    <div className="text-sm font-semibold leading-tight">OTTO Event</div>
                    <div className="text-[11px] text-faint leading-tight mt-0.5">SportWrench</div>
                  </button>
                </div>
              </div>

              <div>
                <label className="block text-sm font-medium text-fg mb-1.5">
                  Search {source === 'otto' ? 'OTTO Event' : 'AES'} tournaments
                </label>
                <input
                  type="text"
                  value={query}
                  onChange={e => setQuery(e.target.value)}
                  placeholder={source === 'otto' ? 'e.g. 2026 FAST Warm Up' : 'e.g. South Texas Power League'}
                  autoFocus
                  className="input"
                />
              </div>

              {/* Results */}
              {query.trim().length >= 2 && (
                <div className="space-y-2 max-h-80 overflow-y-auto">
                  {searching && results.length === 0 && (
                    <div className="text-faint text-sm py-2 text-center">Searching…</div>
                  )}
                  {!searching && results.length === 0 && (
                    <div className="text-faint text-sm py-2 text-center">No tournaments found</div>
                  )}
                  {results.map(ev => (
                    <button
                      key={ev.eventId}
                      onClick={() => pickEvent(ev)}
                      disabled={loading}
                      className="w-full text-left bg-ink hover:bg-panel-2 active:scale-[0.99] disabled:opacity-50 border border-line hover:border-line-hi rounded-xl px-4 py-3 transition-all"
                    >
                      <div className="text-sm font-semibold text-fg">{ev.name}</div>
                      <div className="text-xs text-muted mt-0.5">
                        {fmtRange(ev.startDate, ev.endDate)}
                        {ev.location ? ` · ${ev.location}` : ''}
                        {ev.isPast ? ' · past' : ''}
                      </div>
                    </button>
                  ))}
                </div>
              )}

              {error && (
                <div className="bg-rose-50 border border-rose-200 rounded-xl p-3 text-rose-800 text-sm">{error}</div>
              )}

              {/* Paste-a-URL fallback */}
              <div className="pt-2 border-t border-line">
                {!showUrl ? (
                  <button
                    onClick={() => setShowUrl(true)}
                    className="text-accent-hi hover:underline text-sm font-medium"
                  >
                    Or paste an AES or OTTO Event URL →
                  </button>
                ) : (
                  <div className="space-y-2">
                    <label className="block text-sm font-medium text-fg">Event URL</label>
                    <input
                      type="text"
                      value={eventUrl}
                      onChange={e => setEventUrl(e.target.value)}
                      placeholder={source === 'otto' ? 'https://ottoevent.ai/event/270045' : 'https://www.advancedeventsystems.com/events/46742'}
                      className="input"
                    />
                    <button
                      onClick={continueFromUrl}
                      disabled={loading || !eventUrl}
                      className="btn-primary w-full"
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
              <div className="text-sm text-muted bg-ink border border-line rounded-xl p-3">
                <div className="font-semibold text-fg">{eventName}</div>
                <div className="text-xs text-muted">{divisions.length} divisions</div>
              </div>

              {!teamSearchMode ? (
                <>
                  <div>
                    <label className="block text-sm font-medium text-fg mb-1.5">Division</label>
                    <select
                      value={divisionId}
                      onChange={e => setDivisionId(e.target.value)}
                      className="input"
                    >
                      <option value="">-- Select a division --</option>
                      {divisions.map(d => (
                        <option key={d.id} value={d.id}>{d.name}</option>
                      ))}
                    </select>
                  </div>

                  {error && (
                    <div className="bg-rose-50 border border-rose-200 rounded-xl p-3 text-rose-800 text-sm">{error}</div>
                  )}

                  <button
                    onClick={() => divisionId && loadTeams(eventId, divisionId)}
                    disabled={loading || !divisionId}
                    className="btn-primary w-full"
                  >
                    {loading ? 'Loading teams…' : 'Continue'}
                  </button>

                  <div className="pt-2 border-t border-line">
                    <button
                      onClick={enterTeamSearch}
                      className="text-accent-hi hover:underline text-sm font-medium"
                    >
                      Don&apos;t know the division? Search by team name →
                    </button>
                  </div>
                </>
              ) : (
                <>
                  <div>
                    <label className="block heading text-base text-fg mb-1">Search for your team</label>
                    <p className="text-xs text-muted mb-2">
                      Type a team name — we search all {divisions.length} divisions and pick the right one for you.
                    </p>
                    <input
                      type="text"
                      value={teamQuery}
                      onChange={e => setTeamQuery(e.target.value)}
                      placeholder="e.g. Austin Select 15-1"
                      autoFocus
                      className="input"
                    />
                  </div>

                  {error && (
                    <div className="bg-rose-50 border border-rose-200 rounded-xl p-3 text-rose-800 text-sm">{error}</div>
                  )}

                  {loadingAllTeams ? (
                    <div className="text-muted text-sm py-2 text-center">
                      Loading teams across {divisions.length} divisions…
                    </div>
                  ) : teamQuery.trim().length >= 2 && (() => {
                    const q = teamQuery.trim().toLowerCase();
                    const matches = allTeams
                      .filter(t => (t.teamName || '').toLowerCase().includes(q) || (t.club || '').toLowerCase().includes(q))
                      .slice(0, 40);
                    if (matches.length === 0) {
                      return <div className="text-faint text-sm py-2 text-center">No teams match “{teamQuery.trim()}”</div>;
                    }
                    return (
                      <div className="space-y-2 max-h-80 overflow-y-auto">
                        {matches.map(t => (
                          <button
                            key={`${t.divisionId}-${t.teamCode}`}
                            onClick={() => pickTeamAcrossDivisions(t)}
                            className="w-full text-left bg-ink hover:bg-panel-2 active:scale-[0.99] border border-line hover:border-line-hi rounded-xl px-4 py-3 transition-all"
                          >
                            <div className="text-sm font-semibold text-fg">{t.teamName}</div>
                            <div className="text-xs text-muted mt-0.5">{t.divisionName}{t.displayCode ? ` · ${t.displayCode}` : ''}</div>
                          </button>
                        ))}
                      </div>
                    );
                  })()}

                  <div className="pt-2 border-t border-line">
                    <button
                      onClick={() => { setTeamSearchMode(false); setError(''); }}
                      className="text-muted hover:text-fg text-sm"
                    >
                      ← Pick a division from the list instead
                    </button>
                  </div>
                </>
              )}

              <button
                onClick={() => { setStep('event'); setTeamSearchMode(false); setError(''); }}
                className="w-full text-muted hover:text-fg text-sm py-2"
              >
                ← Back to search
              </button>
            </div>
          )}

          {step === 'team' && (
            <div className="space-y-4">
              <div>
                <label className="block text-sm font-medium text-fg mb-1.5">
                  Default Team
                </label>
                <select
                  value={selectedTeam}
                  onChange={e => setSelectedTeam(e.target.value)}
                  className="input"
                >
                  <option value="">-- Select a team (optional) --</option>
                  {teams.map(t => (
                    <option key={t.teamCode} value={t.teamCode}>
                      {t.teamName}{t.displayCode ? ` (${t.displayCode})` : ''}{t.pool ? ` - ${t.pool}` : ''}
                    </option>
                  ))}
                </select>
                <p className="text-xs text-faint mt-1">
                  This team will be selected by default on the tracker
                </p>
              </div>

              <div className="text-sm text-muted bg-ink border border-line rounded-xl p-3">
                <div className="font-semibold text-fg mb-0.5">Event: {eventName}</div>
                <div className="text-xs">{teams.length} teams found</div>
              </div>

              <button
                onClick={handleSave}
                disabled={!selectedTeam}
                className="btn-primary w-full"
              >
                Save &amp; Continue
              </button>

              <button
                onClick={handleSkipTeam}
                className="btn-ghost w-full !py-2.5 !text-sm"
              >
                Skip (select team later)
              </button>

              <button
                onClick={() => { setStep(divisions.length > 1 ? 'division' : 'event'); setError(''); }}
                className="w-full text-muted hover:text-fg text-sm py-2"
              >
                ← Back
              </button>
            </div>
          )}

          {step === 'done' && (
            <div className="text-center py-8">
              <div className="text-4xl mb-4 text-emerald-600">✓</div>
              <div className="heading text-lg text-fg mb-2">Configuration Saved</div>
              <div className="text-muted text-sm">Redirecting to tracker…</div>
            </div>
          )}
          </div>
        </div>

        <div className="mt-4 text-center">
          <button
            onClick={() => router.push('/')}
            className="text-muted hover:text-fg text-sm underline"
          >
            Cancel
          </button>
        </div>
      </div>
    </div>
  );
}
