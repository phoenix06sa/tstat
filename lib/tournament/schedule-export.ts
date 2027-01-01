// Pure helpers for exporting a team's schedule to group chat text or .ics calendar.
// Zero browser/DOM dependencies so they can be unit-tested directly in Node.

import type { PoolMatch, TournamentData, WorkAssignment } from '@/components/tracker/types';

type ScheduleItem =
  | { kind: 'match'; date: string; time: string; court: string; timestamp: number; match: PoolMatch }
  | { kind: 'work'; date: string; time: string; court: string; timestamp: number; work: WorkAssignment };

function buildChronologicalItems(data: TournamentData): ScheduleItem[] {
  const items: ScheduleItem[] = [];
  for (const m of data.matches) {
    items.push({
      kind: 'match',
      date: m.date || 'Date TBA',
      time: m.time || 'Time TBA',
      court: m.court || '',
      timestamp: m.timestamp ?? Number.MAX_SAFE_INTEGER,
      match: m,
    });
  }
  for (const w of data.workAssignments) {
    items.push({
      kind: 'work',
      date: w.date || 'Date TBA',
      time: w.time || 'Time TBA',
      court: w.court || '',
      timestamp: w.timestamp ?? Number.MAX_SAFE_INTEGER,
      work: w,
    });
  }
  items.sort((a, b) => a.timestamp - b.timestamp);
  return items;
}

export function formatScheduleForChat(data: TournamentData, shareUrl: string): string {
  const lines: string[] = [];
  lines.push(`🏐 ${data.team} — ${data.event}${data.division ? ` (${data.division})` : ''}`);
  if (data.poolName || data.poolCourt) {
    lines.push(`Pool: ${[data.poolName, data.poolCourt].filter(Boolean).join(' · ')}`);
  }

  const allItems = buildChronologicalItems(data);
  const hasAnyScheduled = allItems.some(i => i.kind === 'work' || !(i.match.isPoolPlay && i.match.unscheduled));
  const items = hasAnyScheduled
    ? allItems.filter(i => i.kind === 'work' || !(i.match.isPoolPlay && i.match.unscheduled))
    : allItems;
  const unscheduledPool = hasAnyScheduled
    ? allItems.filter((i): i is Extract<ScheduleItem, { kind: 'match' }> =>
        i.kind === 'match' && !!(i.match.isPoolPlay && i.match.unscheduled)
      )
    : [];
  const byDate = new Map<string, ScheduleItem[]>();
  for (const item of items) {
    if (!byDate.has(item.date)) byDate.set(item.date, []);
    byDate.get(item.date)!.push(item);
  }

  for (const [date, dayItems] of byDate) {
    lines.push('');
    lines.push(`${date}:`);
    for (const item of dayItems) {
      const courtStr = item.court ? ` (${item.court})` : '';
      if (item.kind === 'match') {
        const m = item.match;
        const opp = (m.opponent || '').trim() ? `vs ${m.opponent}` : 'Opponent TBD';
        let result = '';
        if (m.hasScores) {
          const setsStr = m.sets
            .filter(s => s.us !== null && s.them !== null)
            .map(s => `${s.us}-${s.them}`)
            .join(', ');
          const outcome = m.outcome ?? (m.weWon === true ? 'win' : m.weWon === false ? 'loss' : null);
          const badge = outcome === 'win' ? 'W' : outcome === 'loss' ? 'L' : outcome === 'tie' ? 'Split' : '';
          result = setsStr ? ` [${badge ? `${badge} ` : ''}${setsStr}]` : (badge ? ` [${badge}]` : '');
        }
        lines.push(`• ${item.time} — ${opp}${courtStr}${result}`);
      } else {
        lines.push(`• ${item.time} — Work / Ref${courtStr}`);
      }
    }
  }

  if (unscheduledPool.length > 0) {
    lines.push('');
    lines.push('Not scheduled in AES:');
    for (const item of unscheduledPool) {
      const opp = (item.match.opponent || '').trim() ? `vs ${item.match.opponent}` : 'Opponent TBD';
      lines.push(`• ${opp} (no time/court assigned)`);
    }
  }

  if (shareUrl) {
    lines.push('');
    lines.push(`Live tracker: ${shareUrl}`);
  }
  return lines.join('\n');
}

function escapeIcs(s: string): string {
  return (s || '').replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\n/g, '\\n');
}

function fmtIcsLocal(ts: number): string {
  const d = new Date(ts);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}T${pad(d.getHours())}${pad(d.getMinutes())}00`;
}

export function buildScheduleIcs(data: TournamentData, shareUrl: string): string {
  const items = buildChronologicalItems(data).filter(
    i =>
      Number.isFinite(i.timestamp) &&
      i.timestamp < Number.MAX_SAFE_INTEGER &&
      !(i.kind === 'match' && i.match.unscheduled)
  );
  const lines: string[] = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//tstat//Volleyball Tournament Tracker//EN',
    'CALSCALE:GREGORIAN',
  ];

  const stamp = fmtIcsLocal(Date.now());
  items.forEach((item, idx) => {
    const start = fmtIcsLocal(item.timestamp);
    const end = fmtIcsLocal(item.timestamp + 60 * 60 * 1000);
    const summary = item.kind === 'match'
      ? `${data.team} vs ${(item.match.opponent || '').trim() || 'TBD'}`
      : `${data.team} — Work / Ref (${item.work.play || 'Pool'})`;
    const loc = [item.court, data.venue].filter(Boolean).join(' · ');
    const descParts = [
      `${data.event}${data.division ? ` (${data.division})` : ''}`,
      item.kind === 'match' ? item.match.matchName : 'Ref / Work Assignment',
      shareUrl ? `Live tracker: ${shareUrl}` : '',
    ].filter(Boolean);

    lines.push('BEGIN:VEVENT');
    lines.push(`UID:tstat-${data.teamId || 'team'}-${idx}-${start}@tstat`);
    lines.push(`DTSTAMP:${stamp}`);
    lines.push(`DTSTART:${start}`);
    lines.push(`DTEND:${end}`);
    lines.push(`SUMMARY:${escapeIcs(summary)}`);
    if (loc) lines.push(`LOCATION:${escapeIcs(loc)}`);
    lines.push(`DESCRIPTION:${escapeIcs(descParts.join('\n'))}`);
    lines.push('END:VEVENT');
  });

  lines.push('END:VCALENDAR');
  return lines.join('\r\n') + '\r\n';
}
