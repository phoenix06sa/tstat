'use client';

import { useEffect, useMemo, useState } from 'react';
import type { ActiveBracket, BracketCard, TournamentData } from './types';
import { BracketTree } from './BracketTree';
import { BracketMatchList } from './BracketSection';
import { SectionHeader } from './SectionHeader';

interface BracketOption {
  name: string;
  finishRange: string;
  date: string;
  time: string;
  teamCount: number;
  detail: string;
  isOurs: boolean;
  isPredicted: boolean;
  isChallenge: boolean;
  view: ActiveBracket;
}

export function BracketsView({ data }: { data: TournamentData }) {
  const options = useMemo<BracketOption[]>(() => {
    const out: BracketOption[] = [];
    const seen = new Set<string>();
    const activeName = data.activeBracket?.bracketName;

    const addFromCard = (c: BracketCard) => {
      const view =
        (activeName === c.bracketName ? data.activeBracket : null) ||
        data.activeBrackets?.[c.bracketName] ||
        null;
      if (!view || seen.has(c.bracketName)) return;
      seen.add(c.bracketName);
      const isOurs = c.confirmed || activeName === c.bracketName;
      out.push({
        name: c.bracketName,
        finishRange: c.finishRange,
        date: c.bracketDate,
        time: view.startTime || c.time,
        teamCount: c.teamCount,
        detail: c.detail,
        isOurs,
        isPredicted: !isOurs && c.relation !== 'other',
        isChallenge: !c.finishRange,
        view,
      });
    };

    // Division playoff brackets first, then any stepping-stone crossover/challenge rounds
    const divisionCards = (data.bracketCards || []).filter(c => c.finishRange);
    const challengeCards = (data.bracketCards || []).filter(c => !c.finishRange);
    for (const c of divisionCards) addFromCard(c);
    for (const c of challengeCards) addFromCard(c);

    // Fallback: any activeBracket or activeBrackets entry not covered by bracketCards
    if (data.activeBracket && !seen.has(data.activeBracket.bracketName)) {
      seen.add(data.activeBracket.bracketName);
      out.unshift({
        name: data.activeBracket.bracketName,
        finishRange: data.activeBracket.finishRange?.note || '',
        date: '',
        time: data.activeBracket.startTime || '',
        teamCount: 0,
        detail: '',
        isOurs: true,
        isPredicted: false,
        isChallenge: false,
        view: data.activeBracket,
      });
    }
    for (const [name, view] of Object.entries(data.activeBrackets || {})) {
      if (!view || seen.has(name)) continue;
      seen.add(name);
      out.push({
        name,
        finishRange: view.finishRange?.note || '',
        date: '',
        time: view.startTime || '',
        teamCount: 0,
        detail: '',
        isOurs: false,
        isPredicted: false,
        isChallenge: false,
        view,
      });
    }
    return out;
  }, [data]);

  const defaultSelected = useMemo(() => {
    const ours = options.find(o => o.isOurs);
    if (ours) return ours.name;
    const predicted = options.find(o => o.isPredicted && !o.isChallenge);
    if (predicted) return predicted.name;
    return options[0]?.name || '';
  }, [options]);

  const [selectedName, setSelectedName] = useState(defaultSelected);
  const [mode, setMode] = useState<'tree' | 'list'>('tree');

  useEffect(() => {
    if (!options.some(o => o.name === selectedName)) {
      setSelectedName(defaultSelected);
    }
  }, [options, selectedName, defaultSelected]);

  if (options.length === 0) {
    return (
      <div className="panel p-8 text-center">
        <div className="text-4xl mb-3">🏆</div>
        <div className="heading text-fg mb-1">No brackets published yet</div>
        <div className="text-muted text-sm">
          Bracket trees will appear here as soon as the tournament posts playoff brackets.
        </div>
      </div>
    );
  }

  const current = options.find(o => o.name === selectedName) || options[0];

  return (
    <div className="space-y-4">
      <div className="flex items-end justify-between gap-3 flex-wrap">
        <div className="flex-1 min-w-0">
          <SectionHeader
            emoji="🏆"
            title="Brackets"
            subtitle="Classic AES-style bracket view · tap a bracket below to switch"
            divider={false}
          />
        </div>
        <div className="inline-flex bg-panel border border-line rounded-lg p-0.5 shrink-0">
          <button
            type="button"
            onClick={() => setMode('tree')}
            className={`px-2.5 py-1 text-xs font-semibold rounded-md transition-colors ${
              mode === 'tree' ? 'bg-accent text-white' : 'text-muted hover:text-fg'
            }`}
          >
            Tree
          </button>
          <button
            type="button"
            onClick={() => setMode('list')}
            className={`px-2.5 py-1 text-xs font-semibold rounded-md transition-colors ${
              mode === 'list' ? 'bg-accent text-white' : 'text-muted hover:text-fg'
            }`}
          >
            List
          </button>
        </div>
      </div>

      {/* Bracket selector pills */}
      {options.length > 1 && (
        <div className="flex gap-2 overflow-x-auto pb-1 -mx-1 px-1">
          {options.map(opt => {
            const active = opt.name === current.name;
            return (
              <button
                key={opt.name}
                type="button"
                onClick={() => setSelectedName(opt.name)}
                className={`px-3 py-2 rounded-xl text-xs font-semibold whitespace-nowrap border transition-all shrink-0 ${
                  active
                    ? 'bg-accent text-white border-accent shadow-xs'
                    : opt.isOurs
                      ? 'bg-emerald-50 text-emerald-800 border-emerald-200 hover:bg-emerald-100/70'
                      : opt.isPredicted
                        ? 'bg-[#edf3fc] text-accent-hi border-accent/30 hover:bg-[#e2ecfa]'
                        : 'bg-panel text-fg border-line hover:bg-panel-2'
                }`}
              >
                {opt.isOurs ? '★ ' : opt.isPredicted ? '◆ ' : ''}
                {opt.name}
              </button>
            );
          })}
        </div>
      )}

      {/* Selected bracket card */}
      <div className="panel overflow-hidden">
        <div className="px-4 py-3.5 border-b border-line bg-ink/50">
          <div className="flex items-center justify-between gap-2 flex-wrap">
            <div className="flex items-center gap-2 flex-wrap">
              <h2 className="heading text-base text-fg">{current.name}</h2>
              {current.isOurs && (
                <span className="text-[10px] font-bold uppercase tracking-wider text-emerald-700 bg-emerald-50 border border-emerald-200 rounded-md px-1.5 py-0.5">
                  ★ Your bracket
                </span>
              )}
              {current.isPredicted && (
                <span className="text-[10px] font-bold uppercase tracking-wider text-accent-hi bg-[#edf3fc] border border-accent/25 rounded-md px-1.5 py-0.5">
                  ◆ Predicted path
                </span>
              )}
            </div>
            {current.finishRange && (
              <span className="text-xs font-semibold text-emerald-700 tnum">{current.finishRange}</span>
            )}
          </div>
          <div className="text-xs text-muted mt-1 tnum">
            {[
              current.teamCount > 0 ? `${current.teamCount} teams` : '',
              current.date,
              current.time ? `starts ${current.time}` : '',
              current.view.courts.length > 0 ? current.view.courts.join(' · ') : '',
            ]
              .filter(Boolean)
              .join(' · ')}
          </div>
          {current.detail && (
            <div className="text-xs font-medium text-fg mt-1.5">{current.detail}</div>
          )}
        </div>

        {mode === 'tree' ? (
          <BracketTree bracket={current.view} teamCode={data.teamCode} />
        ) : (
          <BracketMatchList view={current.view} teamCode={data.teamCode} />
        )}
      </div>
    </div>
  );
}
