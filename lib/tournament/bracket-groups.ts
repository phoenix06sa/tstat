// Unified bracket grouping & multi-stage tree stitching.
//
// 1. Stitches multi-round feeder brackets (e.g. OTTO "Gold A" -> "Gold Championship")
//    directly into ONE continuous left-to-right AES-style tree, and bundles sibling
//    feeder pools (e.g. "Gold B Pool", "Gold C Pool") on the same unified tier page.
// 2. Groups same-tier sibling brackets sharing a finish range (e.g. "Silver A" + "Silver B")
//    onto one tier tab so parents don't bounce across fragmented mini-tabs.
// 3. Groups stepping-stone Crossover / Challenge rounds into one tab at the end.

import type {
  ActiveBracket,
  ActiveBracketMatch,
  ActiveBracketRound,
  BracketCard,
  TournamentData,
} from '@/components/tracker/types';

export interface BracketSectionItem {
  name: string;
  finishRange: string;
  date: string;
  time: string;
  teamCount: number;
  detail: string;
  isOurs: boolean;
  isPredicted: boolean;
  isChallenge: boolean;
  isPoolGroup: boolean;
  shortKey: string;
  view: ActiveBracket;
}

export interface UnifiedBracketGroup {
  id: string;
  label: string;
  finishRange: string;
  isOurs: boolean;
  isPredicted: boolean;
  isChallenge: boolean;
  /** Primary stitched bracket(s) rendered as AES trees */
  trees: BracketSectionItem[];
  /** Feeder playoff pools (e.g. Gold B Pool, Gold C Pool) rendered right beneath the main tree */
  feederPools: BracketSectionItem[];
}

function tierBaseName(name: string): string {
  const cleaned = (name || '')
    .replace(/\b(Championship|Bracket|Pool)\b/gi, '')
    .replace(/\s{2,}/g, ' ')
    .trim()
    .replace(/\s+[A-Z]$/i, '')
    .trim();
  return cleaned || name;
}

function stageLabelFromDist(distFromFinal: number, totalCols: number): string {
  if (distFromFinal === 0) return 'Final';
  if (distFromFinal === 1) return 'Semifinals';
  if (distFromFinal === 2) return 'Quarterfinals';
  if (distFromFinal === 3) return 'Round of 16';
  return `Round ${Math.max(1, totalCols - distFromFinal)}`;
}

// Check if a slot string (e.g. "W-R2GAM1", "1st-R2GBP", "Winner of Gold A")
// references a feeder item's shortKey (e.g. "R2GA", "R2GBP").
function slotReferencesKey(slotText: string, shortKey: string): boolean {
  if (!slotText || !shortKey || shortKey.length < 3) return false;
  const escaped = shortKey.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  // Match shortKey as a prefix/token after start, hyphen, or space (e.g. W-R2GAM1, 1st-R2GBP)
  const re = new RegExp(`(?:^|[-\\s])${escaped}(?:M\\d+|$|\\b)`, 'i');
  return re.test(slotText);
}

// Stitch one or more feeder brackets directly into a Championship bracket's tree,
// recomputing round columns cleanly from the Championship Final backwards.
function stitchChampionshipTree(
  champ: BracketSectionItem,
  feederBrackets: BracketSectionItem[],
  feederPools: BracketSectionItem[],
): ActiveBracket {
  const cloneMatch = (m: ActiveBracketMatch, idOffset: number, labelPrefix = ''): ActiveBracketMatch => ({
    ...m,
    matchId: m.matchId + idOffset,
    matchName: labelPrefix ? `${labelPrefix} · ${m.matchName}` : m.matchName,
    topSourceId: m.topSourceId ? m.topSourceId + idOffset : null,
    bottomSourceId: m.bottomSourceId ? m.bottomSourceId + idOffset : null,
    sets: [...(m.sets || [])],
  });

  const allMatches = new Map<number, ActiveBracketMatch>();
  const placementMatches: ActiveBracketMatch[] = [];

  // 1) Add championship matches (offset 0)
  for (const r of champ.view.winnersRounds) {
    for (const m of r.matches) {
      const copy = cloneMatch(m, 0);
      // Humanize feeder pool short-code labels like "1st-R2GBP" -> "1st · Gold B Pool"
      // (only when the slot isn't already populated with a real team name)
      for (const fp of feederPools) {
        const s1 = copy.source1 || copy.team1;
        const s2 = copy.source2 || copy.team2;
        if (fp.shortKey && slotReferencesKey(s1, fp.shortKey) && slotReferencesKey(copy.resolvedTeam1, fp.shortKey)) {
          const ord = s1.match(/^(\d+(?:st|nd|rd|th))/i)?.[1] || '1st';
          copy.resolvedTeam1 = `${ord} · ${fp.name}`;
        }
        if (fp.shortKey && slotReferencesKey(s2, fp.shortKey) && slotReferencesKey(copy.resolvedTeam2, fp.shortKey)) {
          const ord = s2.match(/^(\d+(?:st|nd|rd|th))/i)?.[1] || '1st';
          copy.resolvedTeam2 = `${ord} · ${fp.name}`;
        }
      }
      allMatches.set(copy.matchId, copy);
    }
  }
  for (const pm of champ.view.placementMatches) {
    placementMatches.push(cloneMatch(pm, 0));
  }

  // 2) Add each feeder bracket (offset by 100000 * idx) and wire its Final into the Championship match slot
  feederBrackets.forEach((fb, idx) => {
    const offset = (idx + 1) * 100000;
    const prefix = fb.name.replace(/\s*Bracket\s*$/i, '').trim();
    const fbFinalRound = fb.view.winnersRounds[fb.view.winnersRounds.length - 1];
    const fbFinalMatch = fbFinalRound?.matches[0];
    if (!fbFinalMatch) return;
    const fbFinalId = fbFinalMatch.matchId + offset;

    for (const r of fb.view.winnersRounds) {
      for (const m of r.matches) {
        const copy = cloneMatch(m, offset, prefix);
        allMatches.set(copy.matchId, copy);
      }
    }
    for (const pm of fb.view.placementMatches) {
      placementMatches.push(cloneMatch(pm, offset, prefix));
    }

    // Wire fbFinalId into the Championship match slot that references fb.shortKey
    for (const cm of allMatches.values()) {
      if (cm.matchId >= 100000) continue;
      const s1 = cm.source1 || cm.team1;
      const s2 = cm.source2 || cm.team2;
      if (slotReferencesKey(s1, fb.shortKey)) {
        cm.topSourceId = fbFinalId;
        if (slotReferencesKey(cm.resolvedTeam1, fb.shortKey)) {
          cm.resolvedTeam1 = `${prefix} Winner`;
        }
      }
      if (slotReferencesKey(s2, fb.shortKey)) {
        cm.bottomSourceId = fbFinalId;
        if (slotReferencesKey(cm.resolvedTeam2, fb.shortKey)) {
          cm.resolvedTeam2 = `${prefix} Winner`;
        }
      }
    }
  });

  // 3) Recompute distance from Championship Final backwards so all columns align cleanly
  const champFinalRound = champ.view.winnersRounds[champ.view.winnersRounds.length - 1];
  const rootIds = (champFinalRound?.matches || []).map(m => m.matchId);
  const distFromFinal = new Map<number, number>();
  const queue: { id: number; d: number }[] = rootIds.map(id => ({ id, d: 0 }));

  while (queue.length > 0) {
    const { id, d } = queue.shift()!;
    const prev = distFromFinal.get(id);
    if (prev !== undefined && prev >= d) continue;
    distFromFinal.set(id, d);
    const m = allMatches.get(id);
    if (!m) continue;
    if (m.topSourceId && allMatches.has(m.topSourceId)) {
      queue.push({ id: m.topSourceId, d: d + 1 });
    }
    if (m.bottomSourceId && allMatches.has(m.bottomSourceId)) {
      queue.push({ id: m.bottomSourceId, d: d + 1 });
    }
  }

  const maxDist = Math.max(0, ...distFromFinal.values());
  const totalCols = maxDist + 1;
  const cols: ActiveBracketMatch[][] = Array.from({ length: totalCols }, () => []);
  for (const m of allMatches.values()) {
    const d = distFromFinal.get(m.matchId) ?? maxDist;
    const col = Math.max(0, Math.min(maxDist, maxDist - d));
    cols[col].push(m);
  }

  const winnersRounds: ActiveBracketRound[] = cols
    .map((matches, col) => ({
      label: stageLabelFromDist(maxDist - col, totalCols),
      isChampPath: true,
      matches: matches.sort((a, b) => a.matchId - b.matchId),
    }))
    .filter(r => r.matches.length > 0);

  const courts = new Set<string>([
    ...champ.view.courts,
    ...feederBrackets.flatMap(f => f.view.courts),
  ]);

  const startTimes = [champ.time, ...feederBrackets.map(f => f.time)].filter(Boolean);

  return {
    bracketName: `${tierBaseName(champ.name)} Bracket`,
    completeName: champ.view.completeName,
    shortKey: champ.shortKey,
    courts: [...courts].sort((a, b) => a.localeCompare(b, undefined, { numeric: true })),
    winnersRounds,
    placementMatches,
    totalMatches: allMatches.size + placementMatches.length,
    startTime: startTimes[startTimes.length - 1] || champ.view.startTime,
    populated: champ.view.populated || feederBrackets.some(f => f.view.populated),
    finishRange: champ.view.finishRange,
  };
}

export function buildUnifiedBracketGroups(data: TournamentData): UnifiedBracketGroup[] {
  const rawItems: BracketSectionItem[] = [];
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
    const isPoolGroup =
      view.winnersRounds.length === 1 && !view.winnersRounds[0].isChampPath;
    rawItems.push({
      name: c.bracketName,
      finishRange: c.finishRange,
      date: c.bracketDate,
      time: view.startTime || c.time,
      teamCount: c.teamCount,
      detail: c.detail,
      isOurs,
      isPredicted: !isOurs && c.relation !== 'other',
      isChallenge: !c.finishRange,
      isPoolGroup,
      shortKey: view.shortKey || '',
      view,
    });
  };

  const divisionCards = (data.bracketCards || []).filter(c => c.finishRange);
  const challengeCards = (data.bracketCards || []).filter(c => !c.finishRange);
  for (const c of divisionCards) addFromCard(c);
  for (const c of challengeCards) addFromCard(c);

  // Fallback for activeBracket / activeBrackets not in bracketCards
  if (data.activeBracket && !seen.has(data.activeBracket.bracketName)) {
    seen.add(data.activeBracket.bracketName);
    const v = data.activeBracket;
    rawItems.unshift({
      name: v.bracketName,
      finishRange: v.finishRange?.note || '',
      date: '',
      time: v.startTime || '',
      teamCount: 0,
      detail: '',
      isOurs: true,
      isPredicted: false,
      isChallenge: false,
      isPoolGroup: v.winnersRounds.length === 1 && !v.winnersRounds[0].isChampPath,
      shortKey: v.shortKey || '',
      view: v,
    });
  }
  for (const [name, v] of Object.entries(data.activeBrackets || {})) {
    if (!v || seen.has(name)) continue;
    seen.add(name);
    const hasUsInPool = Boolean(v.poolStandings?.some(s => s.isUs));
    rawItems.push({
      name,
      finishRange: v.finishRange?.note || '',
      date: v.date || '',
      time: v.startTime || '',
      teamCount: v.poolStandings?.length || 0,
      detail: '',
      isOurs: hasUsInPool,
      isPredicted: false,
      isChallenge: false,
      isPoolGroup: v.winnersRounds.length === 1 && !v.winnersRounds[0].isChampPath,
      shortKey: v.shortKey || '',
      view: v,
    });
  }

  const divItems = rawItems.filter(i => !i.isChallenge);
  const chalItems = rawItems.filter(i => i.isChallenge);
  const consumed = new Set<string>();
  const groups: UnifiedBracketGroup[] = [];

  // Pass 1: Detect Championship brackets fed by sibling Round 2 brackets/pools (e.g. Gold A/B/C -> Gold Championship)
  for (const item of divItems) {
    if (consumed.has(item.name) || item.isPoolGroup) continue;
    const slotTexts: string[] = [];
    for (const r of item.view.winnersRounds) {
      for (const m of r.matches) {
        if (m.source1) slotTexts.push(m.source1);
        if (m.source2) slotTexts.push(m.source2);
        if (m.team1) slotTexts.push(m.team1);
        if (m.team2) slotTexts.push(m.team2);
      }
    }

    const feeders = divItems.filter(other =>
      other.name !== item.name
      && !consumed.has(other.name)
      && other.shortKey
      && slotTexts.some(st => slotReferencesKey(st, other.shortKey)),
    );

    if (feeders.length > 0) {
      const feederBrackets = feeders.filter(f => !f.isPoolGroup);
      const feederPools = feeders.filter(f => f.isPoolGroup);
      consumed.add(item.name);
      for (const f of feeders) consumed.add(f.name);

      const stitchedView = stitchChampionshipTree(item, feederBrackets, feederPools);
      const tierLabel = tierBaseName(item.name);
      const allGroupItems = [item, ...feeders];
      const combinedRange = feeders.find(f => f.finishRange)?.finishRange || item.finishRange;
      const combinedTeams = feeders.reduce((sum, f) => sum + (f.teamCount || 0), 0) || item.teamCount;

      const stitchedItem: BracketSectionItem = {
        name: `${tierLabel} Bracket`,
        finishRange: combinedRange,
        date: feeders[0]?.date || item.date,
        time: stitchedView.startTime || item.time,
        teamCount: combinedTeams,
        detail: item.detail || feeders.find(f => f.detail)?.detail || '',
        isOurs: allGroupItems.some(x => x.isOurs),
        isPredicted: !allGroupItems.some(x => x.isOurs) && allGroupItems.some(x => x.isPredicted),
        isChallenge: false,
        isPoolGroup: false,
        shortKey: item.shortKey,
        view: stitchedView,
      };

      groups.push({
        id: `tier-${tierLabel.toLowerCase()}`,
        label: tierLabel,
        finishRange: combinedRange,
        isOurs: stitchedItem.isOurs,
        isPredicted: stitchedItem.isPredicted,
        isChallenge: false,
        trees: [stitchedItem],
        feederPools,
      });
    }
  }

  // Pass 2: Group remaining division items that share BOTH tierBaseName AND finishRange
  // (e.g. "Silver A Bracket" + "Silver B Bracket" both 11th-18th -> one "Silver" tab)
  const remaining = divItems.filter(i => !consumed.has(i.name));
  const bucketMap = new Map<string, BracketSectionItem[]>();
  const bucketOrder: string[] = [];

  for (const item of remaining) {
    const base = tierBaseName(item.name);
    const key = item.finishRange ? `${base.toLowerCase()}|${item.finishRange}` : item.name.toLowerCase();
    if (!bucketMap.has(key)) {
      bucketMap.set(key, []);
      bucketOrder.push(key);
    }
    bucketMap.get(key)!.push(item);
  }

  for (const key of bucketOrder) {
    const members = bucketMap.get(key)!;
    const isMulti = members.length > 1;
    const label = isMulti ? tierBaseName(members[0].name) : members[0].name;
    groups.push({
      id: `grp-${key}`,
      label,
      finishRange: members[0].finishRange,
      isOurs: members.some(m => m.isOurs),
      isPredicted: !members.some(m => m.isOurs) && members.some(m => m.isPredicted),
      isChallenge: false,
      trees: members.filter(m => !m.isPoolGroup),
      feederPools: members.filter(m => m.isPoolGroup),
    });
  }

  // Pass 3: Group all stepping-stone Crossover / Challenge brackets under one tab at the end
  if (chalItems.length > 0) {
    const firstWord = chalItems[0].name.match(/^([A-Za-z]+)/)?.[1] || 'Challenge';
    const label = firstWord.endsWith('s') ? firstWord : `${firstWord}s`;
    groups.push({
      id: 'grp-challenge',
      label,
      finishRange: '',
      isOurs: chalItems.some(m => m.isOurs),
      isPredicted: !chalItems.some(m => m.isOurs) && chalItems.some(m => m.isPredicted),
      isChallenge: true,
      trees: chalItems,
      feederPools: [],
    });
  }

  return groups;
}
