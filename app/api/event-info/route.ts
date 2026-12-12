import { NextResponse } from 'next/server';
import { aes } from '@/lib/aes';
import { isOttoEvent, getOttoEventInfo } from '@/lib/otto';

export const dynamic = 'force-dynamic';
export const maxDuration = 30;

// Lightweight event metadata lookup — used to backfill real tournament
// names for saved tournaments without loading full tournament data.
export async function GET(req: Request) {
  const { searchParams } = new URL(req.url);
  const event = searchParams.get('event');
  const division = searchParams.get('division');

  if (!event) {
    return NextResponse.json({ error: 'Missing required param: event' }, { status: 400 });
  }

  if (isOttoEvent(event)) {
    const info = await getOttoEventInfo(event, division);
    if (!info) return NextResponse.json({ error: 'Event not found' }, { status: 404 });
    return NextResponse.json(info);
  }

  const info = await aes(`/api/event/${event}`, 300);
  if (!info) {
    return NextResponse.json({ error: 'Event not found' }, { status: 404 });
  }

  const divisions = (info.Divisions || []).map((d: { DivisionId: number; Name: string }) => ({
    id: String(d.DivisionId),
    name: d.Name,
  }));
  const divisionName = division
    ? divisions.find((d: { id: string }) => d.id === division)?.name || ''
    : '';

  return NextResponse.json({ name: info.Name || '', division: divisionName, divisions });
}
