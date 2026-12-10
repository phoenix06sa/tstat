'use client';

import { useState } from 'react';
import type { EventNote, TournamentData } from './types';

// Pull short venue prefixes (e.g. "VSCB" from "VSCB Ct 33", "ADS" from "ADS Ct 18")
// from the team's courts + predicted brackets so relevant venue rules float to the top.
function extractOurVenueTokens(data: TournamentData): Set<string> {
  const courts: string[] = [];
  if (data.poolCourt) courts.push(data.poolCourt);
  for (const p of data.pools) if (p.poolCourt) courts.push(p.poolCourt);
  for (const m of data.matches) if (m.court) courts.push(m.court);
  for (const w of data.workAssignments) if (w.court) courts.push(w.court);
  for (const fp of data.futurePaths) if (fp.court) courts.push(fp.court);

  const tokens = new Set<string>();
  for (const c of courts) {
    const m = c.trim().match(/^([A-Za-z]{2,8})\b/);
    if (m && m[1].toLowerCase() !== 'court' && m[1].toLowerCase() !== 'ct') {
      tokens.add(m[1].toUpperCase());
    }
  }
  return tokens;
}

function matchesOurVenue(note: EventNote, tokens: Set<string>): boolean {
  if (tokens.size === 0) return false;
  const hay = `${note.title} ${note.text}`.toUpperCase();
  for (const tok of tokens) {
    if (hay.includes(`(${tok})`) || new RegExp(`\\b${tok}\\b`).test(hay)) return true;
  }
  return false;
}

export function EventNotesCard({ data }: { data: TournamentData }) {
  const [open, setOpen] = useState(false);
  const notes = data.eventNotes || [];
  if (notes.length === 0) return null;

  const venueTokens = extractOurVenueTokens(data);
  const sorted = [...notes].sort((a, b) => {
    const am = matchesOurVenue(a, venueTokens) ? 0 : 1;
    const bm = matchesOurVenue(b, venueTokens) ? 0 : 1;
    return am - bm;
  });
  const ourCount = sorted.filter(n => matchesOurVenue(n, venueTokens)).length;

  return (
    <div className="bg-slate-900/85 rounded-2xl border border-slate-800/90 ring-1 ring-white/[0.03] overflow-hidden">
      <button
        onClick={() => setOpen(o => !o)}
        className="w-full px-4 py-3.5 flex items-center justify-between gap-2 text-left hover:bg-slate-800/50 active:bg-slate-800/70 transition-colors"
      >
        <div className="min-w-0">
          <div className="flex items-center gap-2 flex-wrap">
            <span className="text-sm font-semibold text-white">ℹ️ Venue &amp; Event Notes</span>
            <span className="text-[11px] font-mono tabular-nums text-slate-300 bg-slate-800 border border-slate-700 rounded-md px-1.5 py-0.5">
              {notes.length}
            </span>
            {ourCount > 0 && (
              <span className="text-[10px] font-bold uppercase tracking-wide text-emerald-300 bg-emerald-500/15 border border-emerald-500/30 rounded-md px-1.5 py-0.5">
                {ourCount} for your gym{ourCount === 1 ? '' : 's'}
              </span>
            )}
          </div>
          <div className="text-xs text-slate-400 mt-0.5">Gym rules, seating, food, and parking info from AES</div>
        </div>
        <span className="text-slate-500 text-xs shrink-0">{open ? '▲' : '▼'}</span>
      </button>

      {open && (
        <div className="border-t border-slate-800 divide-y divide-slate-800/80">
          {sorted.map((n, i) => {
            const isOurs = matchesOurVenue(n, venueTokens);
            return (
              <div key={i} className={`px-4 py-3 ${isOurs ? 'bg-emerald-950/25' : ''}`}>
                <div className="flex items-center gap-2 flex-wrap mb-1">
                  {n.title && <div className="text-sm font-semibold text-slate-100">{n.title}</div>}
                  {isOurs && (
                    <span className="text-[10px] font-bold uppercase tracking-wide text-emerald-300 bg-emerald-500/15 border border-emerald-500/30 rounded-md px-1.5 py-0.5">
                      Your venue
                    </span>
                  )}
                </div>
                {n.text && (
                  <div className="text-xs text-slate-300 whitespace-pre-line break-words leading-relaxed">
                    {n.text}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
