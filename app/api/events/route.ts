import { NextResponse } from 'next/server';
import { encodeEventId } from '@/lib/aes';
import { searchOttoEvents } from '@/lib/otto';

export const dynamic = 'force-dynamic';
export const maxDuration = 30;

// AES has TWO public event directories:
// 1. results.advancedeventsystems.com/odata/events/scheduler — the directory
//    behind AES Results' "Search Events" page. Includes BOTH standard events
//    and standalone/scheduler-only events (negative EventIds, high school
//    events, Tour of Texas Warm Up, etc.) and returns ServerSafeKey directly.
// 2. www.advancedeventsystems.com/api/events — the AES Registration directory,
//    which also lists upcoming events whose schedules aren't published yet.
// We query both in parallel and merge/deduplicate by eventId so every event
// searchable on AES is findable here too.
const RESULTS_EVENTS_API = 'https://results.advancedeventsystems.com/odata/events/scheduler';
const REG_EVENTS_API = 'https://www.advancedeventsystems.com/api/events';
const HEADERS = {
  accept: 'application/json, text/plain, */*',
  'user-agent': 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36',
};

interface AesRegEvent {
  eventId: number;
  name: string;
  startDate: string;
  endDate: string;
  locationName?: string;
  host?: string;
  isPastEvent?: boolean;
}

interface AesSchedulerEvent {
  ServerSafeKey: string;
  SchedulerId: number;
  Name: string;
  StartDate: string;
  EndDate: string;
  LocationName?: string;
  City?: string;
}

interface NormalizedEvent {
  eventId: string;
  numericId: number;
  name: string;
  startDate: string;
  endDate: string;
  location: string;
  isPast: boolean;
}

// Split a search query into OData `contains` tokens so queries like
// "tour of texas warmup" still match "2027 Tour of Texas Warm Up".
function buildTokenFilter(field: string, q: string): string {
  const normalized = q
    .toLowerCase()
    .replace(/\bwarm-?up\b/g, 'warm up')
    .replace(/'/g, "''");
  const tokens = normalized.split(/\s+/).filter(t => t.length >= 2).slice(0, 6);
  if (tokens.length === 0) return `contains(tolower(${field}),'${normalized}')`;
  return tokens.map(t => `contains(tolower(${field}),'${t}')`).join(' and ');
}

export async function GET(req: Request) {
  const { searchParams } = new URL(req.url);
  const q = (searchParams.get('q') || '').trim();
  const source = (searchParams.get('source') || 'aes').toLowerCase();
  // Require a couple characters so we never request the entire directory
  if (q.length < 2) return NextResponse.json({ events: [] });

  if (source === 'otto') {
    try {
      const events = await searchOttoEvents(q);
      return NextResponse.json({ events });
    } catch (e) {
      return NextResponse.json({ events: [], error: String(e) }, { status: 500 });
    }
  }

  const resultsUrl = `${RESULTS_EVENTS_API}?$filter=${encodeURIComponent(buildTokenFilter('Name', q))}&$orderby=${encodeURIComponent('StartDate desc')}&$top=25`;
  const regUrl = `${REG_EVENTS_API}?$filter=${encodeURIComponent(buildTokenFilter('name', q))}&$orderby=${encodeURIComponent('startDate desc')}&$top=25`;

  try {
    const [resultsRes, regRes] = await Promise.allSettled([
      fetch(resultsUrl, { headers: HEADERS, next: { revalidate: 300 } } as RequestInit),
      fetch(regUrl, { headers: HEADERS, next: { revalidate: 300 } } as RequestInit),
    ]);

    const byId = new Map<string, NormalizedEvent>();
    const now = Date.now();

    if (resultsRes.status === 'fulfilled' && resultsRes.value.ok) {
      const data = await resultsRes.value.json();
      for (const e of (data.value || []) as AesSchedulerEvent[]) {
        if (!e.ServerSafeKey) continue;
        const endTs = e.EndDate ? new Date(e.EndDate).getTime() : 0;
        byId.set(e.ServerSafeKey, {
          eventId: e.ServerSafeKey,
          numericId: e.SchedulerId || 0,
          name: (e.Name || '').trim(),
          startDate: e.StartDate || '',
          endDate: e.EndDate || '',
          location: [e.LocationName, e.City].filter(Boolean).join(', '),
          isPast: endTs > 0 && endTs < now,
        });
      }
    }

    if (regRes.status === 'fulfilled' && regRes.value.ok) {
      const data = await regRes.value.json();
      for (const e of (data.value || []) as AesRegEvent[]) {
        const key = encodeEventId(e.eventId);
        if (byId.has(key)) continue;
        byId.set(key, {
          eventId: key,
          numericId: e.eventId,
          name: (e.name || '').trim(),
          startDate: e.startDate || '',
          endDate: e.endDate || '',
          location: e.locationName || e.host || '',
          isPast: !!e.isPastEvent,
        });
      }
    }

    const events = [...byId.values()]
      .sort((a, b) => (b.startDate || '').localeCompare(a.startDate || ''))
      .slice(0, 25);

    return NextResponse.json({ events });
  } catch (e) {
    return NextResponse.json({ events: [], error: String(e) }, { status: 500 });
  }
}
