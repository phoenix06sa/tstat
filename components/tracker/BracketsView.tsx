'use client';

import { useEffect, useMemo, useState } from 'react';
import type { TournamentData } from './types';
import { BracketTree } from './BracketTree';
import { BracketMatchList } from './BracketSection';
import { SectionHeader } from './SectionHeader';
import {
  buildUnifiedBracketGroups,
  type BracketSectionItem,
  type UnifiedBracketGroup,
} from '@/lib/tournament/bracket-groups';

const ALL_TAB_ID = '__all__';

export function BracketsView({ data }: { data: TournamentData }) {
  const groups = useMemo(() => buildUnifiedBracketGroups(data), [data]);

  const defaultTab = useMemo(() => {
    const ours = groups.find(g => g.isOurs && !g.isChallenge);
    if (ours) return ours.id;
    const predicted = groups.find(g => g.isPredicted && !g.isChallenge);
    if (predicted) return predicted.id;
    return groups[0]?.id || ALL_TAB_ID;
  }, [groups]);

  const [selectedId, setSelectedId] = useState(defaultTab);
  const [mode, setMode] = useState<'tree' | 'list'>('tree');
  const [expandedFeeders, setExpandedFeeders] = useState<Set<string>>(new Set());

  const toggleFeeders = (groupId: string) =>
    setExpandedFeeders(prev => {
      const next = new Set(prev);
      if (next.has(groupId)) next.delete(groupId);
      else next.add(groupId);
      return next;
    });

  useEffect(() => {
    if (selectedId !== ALL_TAB_ID && !groups.some(g => g.id === selectedId)) {
      setSelectedId(defaultTab);
    }
  }, [groups, selectedId, defaultTab]);

  if (groups.length === 0) {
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

  const renderBracketCard = (item: BracketSectionItem) => (
    <div key={item.name} className="panel overflow-hidden">
      <div className="px-4 py-3.5 border-b border-line bg-ink/50">
        <div className="flex items-center justify-between gap-2 flex-wrap">
          <div className="flex items-center gap-2 flex-wrap">
            <h2 className="heading text-base text-fg">{item.name}</h2>
            {item.isOurs && (
              <span className="text-[10px] font-bold uppercase tracking-wider text-emerald-700 bg-emerald-50 border border-emerald-200 rounded-md px-1.5 py-0.5">
                ★ Your bracket
              </span>
            )}
            {item.isPredicted && (
              <span className="text-[10px] font-bold uppercase tracking-wider text-accent-hi bg-[#edf3fc] border border-accent/25 rounded-md px-1.5 py-0.5">
                ◆ Predicted path
              </span>
            )}
          </div>
          {item.finishRange && (
            <span className="text-xs font-semibold text-emerald-700 tnum">{item.finishRange}</span>
          )}
        </div>
        <div className="text-xs text-muted mt-1 tnum">
          {[
            item.teamCount > 0 ? `${item.teamCount} teams` : '',
            item.date,
            item.time ? `starts ${item.time}` : '',
            item.view.courts.length > 0 ? item.view.courts.join(' · ') : '',
          ]
            .filter(Boolean)
            .join(' · ')}
        </div>
        {item.detail && (
          <div className="text-xs font-medium text-fg mt-1.5">{item.detail}</div>
        )}
      </div>

      {mode === 'tree' ? (
        <BracketTree bracket={item.view} teamCode={data.teamCode} />
      ) : (
        <BracketMatchList view={item.view} teamCode={data.teamCode} />
      )}
    </div>
  );

  const renderGroup = (g: UnifiedBracketGroup, showGroupHeader: boolean) => {
    // Auto-open qualifying pools when the bracket above is a single final match
    // (e.g. Gold Bracket: 1st Challenge Pool 1 vs 1st Challenge Pool 2) so the
    // Round 2 Challenge Pools are visible immediately; still toggleable.
    const defaultOpen = g.trees.length === 1 && g.trees[0].view.totalMatches <= 1;
    const feedersOpen = defaultOpen ? !expandedFeeders.has(g.id) : expandedFeeders.has(g.id);
    return (
      <div key={g.id} className="space-y-3">
        {showGroupHeader && (
          <div className="flex items-center gap-2 px-0.5 pt-1">
            <span className="eyebrow !text-accent-hi">{g.label}</span>
            {g.finishRange && <span className="text-xs text-muted tnum">{g.finishRange}</span>}
            <div className="h-px flex-1 bg-line" />
          </div>
        )}
        {g.trees.map(renderBracketCard)}
        {g.feederPools.length > 0 && (
          g.trees.length > 0 ? (
            <div className="space-y-3">
              <button
                type="button"
                onClick={() => toggleFeeders(g.id)}
                className="w-full panel panel-hover px-4 py-3 flex items-center justify-between gap-3 text-left"
              >
                <div className="min-w-0">
                  <div className="text-sm font-semibold text-fg">
                    {g.label} Qualifying Pools <span className="text-xs font-normal text-muted">(1st advances above)</span>
                  </div>
                  <div className="text-xs text-muted truncate mt-0.5">
                    {g.feederPools.map(p => p.name).join(' · ')}
                  </div>
                </div>
                <span className="text-xs font-semibold text-accent-hi shrink-0">
                  {feedersOpen ? 'Hide ▲' : 'Show ▼'}
                </span>
              </button>
              {feedersOpen && g.feederPools.map(renderBracketCard)}
            </div>
          ) : (
            <div className="space-y-3">
              {g.feederPools.map(renderBracketCard)}
            </div>
          )
        )}
      </div>
    );
  };

  const visibleGroups =
    selectedId === ALL_TAB_ID
      ? groups.filter(g => !g.isChallenge)
      : groups.filter(g => g.id === selectedId);
  const shownGroups = visibleGroups.length > 0 ? visibleGroups : groups;

  return (
    <div className="space-y-4">
      <div className="flex items-end justify-between gap-3 flex-wrap">
        <div className="flex-1 min-w-0">
          <SectionHeader
            emoji="🏆"
            title="Brackets"
            subtitle="Unified AES-style bracket trees · tap a tier or All to view everything"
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

      {/* Unified tier selector pills + All option */}
      {groups.length > 1 && (
        <div className="flex gap-2 overflow-x-auto pb-1 -mx-1 px-1">
          <button
            type="button"
            onClick={() => setSelectedId(ALL_TAB_ID)}
            className={`px-3 py-2 rounded-xl text-xs font-semibold whitespace-nowrap border transition-all shrink-0 ${
              selectedId === ALL_TAB_ID
                ? 'bg-accent text-white border-accent shadow-xs'
                : 'bg-panel text-fg border-line hover:bg-panel-2'
            }`}
          >
            All Brackets
          </button>
          {groups.map(g => {
            const active = selectedId === g.id;
            return (
              <button
                key={g.id}
                type="button"
                onClick={() => setSelectedId(g.id)}
                className={`px-3 py-2 rounded-xl text-xs font-semibold whitespace-nowrap border transition-all shrink-0 ${
                  active
                    ? 'bg-accent text-white border-accent shadow-xs'
                    : g.isOurs
                      ? 'bg-emerald-50 text-emerald-800 border-emerald-200 hover:bg-emerald-100/70'
                      : g.isPredicted
                        ? 'bg-[#edf3fc] text-accent-hi border-accent/30 hover:bg-[#e2ecfa]'
                        : 'bg-panel text-fg border-line hover:bg-panel-2'
                }`}
              >
                {g.isOurs ? '★ ' : g.isPredicted ? '◆ ' : ''}
                {g.label}
              </button>
            );
          })}
        </div>
      )}

      {/* Render selected unified tier or all division tiers stacked */}
      <div className="space-y-6">
        {shownGroups.map(g => renderGroup(g, selectedId === ALL_TAB_ID && shownGroups.length > 1))}
      </div>
    </div>
  );
}
