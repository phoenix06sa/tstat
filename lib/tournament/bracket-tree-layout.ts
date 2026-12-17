// Pure coordinate & connector layout engine for the AES-style visual bracket tree.
//
// Supports two topologies automatically:
// 1. Standard left-to-right elimination tree (2, 3, 4, 6, 8, 12, 16 teams) with
//    explicit Round 1 BYE slots and orthogonal SVG connectors.
// 2. Center-start ("compass") Power / Consolation brackets (like AES 8-team or
//    16-team Power Brackets): Round 1 starts in the center, winners advance right,
//    and Round 1 losers advance left into the consolation bracket.

import type { ActiveBracketMatch, ActiveBracketRound } from '@/components/tracker/types';

export const CARD_W = 232;
export const CARD_H = 104;
export const BYE_H = 44;
export const COL_GAP = 34;
export const SLOT_GAP = 16;
export const HEADER_H = 30;
export const PAD_Y = 8;

export interface PositionedMatch {
  match: ActiveBracketMatch;
  col: number;
  x: number;
  y: number;
  centerY: number;
  side: 'center' | 'right' | 'left';
}

export interface PositionedBye {
  id: string;
  label: string;
  teamCode: string;
  isUs: boolean;
  col: number;
  x: number;
  y: number;
  centerY: number;
  targetMatchId: number;
  slot: 'top' | 'bottom';
}

export interface TreeConnector {
  fromId: number | string;
  toId: number;
  slot: 'top' | 'bottom';
  x1: number;
  y1: number;
  midX: number;
  x2: number;
  y2: number;
  highlight: boolean;
  isBye?: boolean;
}

export interface BracketTreeLayout {
  nodes: PositionedMatch[];
  byes: PositionedBye[];
  connectors: TreeConnector[];
  width: number;
  height: number;
  columnHeaders: { col: number; x: number; label: string; isFinal: boolean; side: 'center' | 'right' | 'left' }[];
  /** True when losers advance left from a center Round 1 column */
  isCenterStart: boolean;
  /** X pixel coordinate of the starting Round 1 column (for auto-centering horizontal scroll) */
  initialScrollX: number;
  /** Placement matches NOT absorbed into the left losers tree (e.g. 3rd / 7th place) */
  remainingPlacementMatches: ActiveBracketMatch[];
}

function parseMatchRef(text: string): { kind: 'winner' | 'loser'; matchNum: number } | null {
  const mm = (text || '').match(/^(Winner|Loser)\s+of\s+Match\s+(\d+)/i);
  if (!mm) return null;
  return { kind: mm[1].toLowerCase() as 'winner' | 'loser', matchNum: Number(mm[2]) };
}

function leftColumnLabel(distFromCenter: number, totalLeftCols: number): string {
  if (distFromCenter === totalLeftCols) {
    return totalLeftCols >= 2 ? '← 5th Place' : '← Consolation';
  }
  if (distFromCenter === 1) return '← Consolation';
  return `← Consolation R${distFromCenter}`;
}

export function computeBracketTreeLayout(
  winnersRounds: ActiveBracketRound[],
  placementMatches: ActiveBracketMatch[] = [],
): BracketTreeLayout {
  if (!winnersRounds || winnersRounds.length === 0) {
    return {
      nodes: [],
      byes: [],
      connectors: [],
      width: 0,
      height: 0,
      columnHeaders: [],
      isCenterStart: false,
      initialScrollX: 0,
      remainingPlacementMatches: placementMatches,
    };
  }

  const numRightCols = winnersRounds.length;
  const colOf = new Map<number, number>();
  const matchById = new Map<number, ActiveBracketMatch>();

  winnersRounds.forEach((round, col) => {
    for (const m of round.matches) {
      matchById.set(m.matchId, m);
      colOf.set(m.matchId, col);
    }
  });

  // Map match number -> matchId across BOTH winners and placement matches
  const matchByNum = new Map<number, number>();
  for (const m of [...matchById.values(), ...placementMatches]) {
    const mm = (m.matchName || '').match(/Match\s+(\d+)/i);
    if (mm) matchByNum.set(Number(mm[1]), m.matchId);
  }

  const inferWinnerSource = (explicit: number | null | undefined, text: string): number | null => {
    if (explicit && matchById.has(explicit)) return explicit;
    const ref = parseMatchRef(text);
    if (ref && ref.kind === 'winner') {
      const id = matchByNum.get(ref.matchNum);
      if (id && matchById.has(id)) return id;
    }
    return null;
  };

  const sourcesOf = new Map<number, { top: number | null; bottom: number | null }>();
  const isReferenced = new Set<number>();
  for (const m of matchById.values()) {
    const top = inferWinnerSource(m.topSourceId, m.source1 || m.team1);
    const bottom = inferWinnerSource(m.bottomSourceId, m.source2 || m.team2);
    sourcesOf.set(m.matchId, { top, bottom });
    if (top) isReferenced.add(top);
    if (bottom) isReferenced.add(bottom);
  }

  const roots: number[] = [];
  for (const m of winnersRounds[numRightCols - 1].matches) roots.push(m.matchId);
  for (let c = numRightCols - 2; c >= 0; c--) {
    for (const m of winnersRounds[c].matches) {
      if (!isReferenced.has(m.matchId) && !roots.includes(m.matchId)) roots.push(m.matchId);
    }
  }

  const placed = new Map<number, PositionedMatch>();
  const byes: PositionedBye[] = [];
  const colNextMinY = new Array<number>(numRightCols).fill(HEADER_H + PAD_Y);
  let nextLeafY = HEADER_H + PAD_Y;

  const placeAt = (id: number, desiredY: number): PositionedMatch => {
    const col = colOf.get(id) ?? 0;
    const y = Math.max(desiredY, colNextMinY[col]);
    colNextMinY[col] = y + CARD_H + SLOT_GAP;
    nextLeafY = Math.max(nextLeafY, y + CARD_H + SLOT_GAP);
    const node: PositionedMatch = {
      match: matchById.get(id)!,
      col,
      x: col * (CARD_W + COL_GAP),
      y,
      centerY: y + CARD_H / 2,
      side: col === 0 ? 'center' : 'right',
    };
    placed.set(id, node);
    return node;
  };

  const placeBye = (
    targetMatch: ActiveBracketMatch,
    targetCol: number,
    slot: 'top' | 'bottom',
    desiredY: number,
  ): PositionedBye => {
    const byeCol = Math.max(0, targetCol - 1);
    const y = Math.max(desiredY, colNextMinY[byeCol]);
    colNextMinY[byeCol] = y + BYE_H + SLOT_GAP;
    nextLeafY = Math.max(nextLeafY, y + BYE_H + SLOT_GAP);
    const label = slot === 'top'
      ? (targetMatch.resolvedTeam1 || targetMatch.team1 || 'BYE')
      : (targetMatch.resolvedTeam2 || targetMatch.team2 || 'BYE');
    const teamCode = slot === 'top' ? targetMatch.team1code : targetMatch.team2code;
    const bye: PositionedBye = {
      id: `bye-${targetMatch.matchId}-${slot}`,
      label,
      teamCode,
      isUs: Boolean(targetMatch.hasUs && ((slot === 'top' && targetMatch.team1code) || (slot === 'bottom' && targetMatch.team2code))),
      col: byeCol,
      x: byeCol * (CARD_W + COL_GAP),
      y,
      centerY: y + BYE_H / 2,
      targetMatchId: targetMatch.matchId,
      slot,
    };
    byes.push(bye);
    return bye;
  };

  const visit = (id: number, stack = new Set<number>()): PositionedMatch => {
    if (placed.has(id)) return placed.get(id)!;
    if (stack.has(id)) return placeAt(id, nextLeafY);
    stack.add(id);

    const m = matchById.get(id)!;
    const col = colOf.get(id) ?? 0;
    const src = sourcesOf.get(id) || { top: null, bottom: null };

    let topCenterY: number | null = null;
    let botCenterY: number | null = null;

    if (src.top && src.bottom) {
      const topNode = visit(src.top, stack);
      const botNode = visit(src.bottom, stack);
      topCenterY = topNode.centerY;
      botCenterY = botNode.centerY;
    } else if (!src.top && src.bottom && col > 0) {
      const bye = placeBye(m, col, 'top', nextLeafY);
      const botNode = visit(src.bottom, stack);
      topCenterY = bye.centerY;
      botCenterY = botNode.centerY;
    } else if (src.top && !src.bottom && col > 0) {
      const topNode = visit(src.top, stack);
      const bye = placeBye(m, col, 'bottom', nextLeafY);
      topCenterY = topNode.centerY;
      botCenterY = bye.centerY;
    } else if (src.top) {
      topCenterY = visit(src.top, stack).centerY;
    } else if (src.bottom) {
      botCenterY = visit(src.bottom, stack).centerY;
    }

    let desiredY: number;
    if (topCenterY !== null && botCenterY !== null) {
      desiredY = (topCenterY + botCenterY) / 2 - CARD_H / 2;
    } else if (topCenterY !== null) {
      desiredY = topCenterY - CARD_H / 2;
    } else if (botCenterY !== null) {
      desiredY = botCenterY - CARD_H / 2;
    } else {
      desiredY = nextLeafY;
    }
    return placeAt(id, desiredY);
  };

  for (const r of roots) visit(r);
  for (let c = 0; c < numRightCols; c++) {
    for (const m of winnersRounds[c].matches) {
      if (!placed.has(m.matchId)) visit(m.matchId);
    }
  }

  // ─── Detect Center-Start (Compass) Left Losers Tree ───
  // Look for placement matches fed by Round 1 (col 0) losers, then walk forward
  // through subsequent WINNER-fed consolation rounds (e.g. Match 7 & 8 -> Match 10).
  const round1Ids = new Set(winnersRounds[0].matches.map(m => m.matchId));
  const placementById = new Map(placementMatches.map(m => [m.matchId, m]));

  const inferAnySource = (
    explicit: number | null | undefined,
    text: string,
    expectedKind: 'loser' | 'winner',
    allowedIds: Set<number>,
  ): number | null => {
    const ref = parseMatchRef(text);
    if (ref && ref.kind === expectedKind) {
      const id = matchByNum.get(ref.matchNum);
      if (id && allowedIds.has(id)) return id;
    }
    if (explicit && allowedIds.has(explicit)) {
      // Only trust explicit pointer if text doesn't contradict expectedKind
      if (!ref || ref.kind === expectedKind) return explicit;
    }
    return null;
  };

  interface LeftEntry {
    match: ActiveBracketMatch;
    depth: number; // 1 = immediately left of Round 1, 2 = next col left, ...
    topSrc: number | null;
    botSrc: number | null;
  }

  const leftEntries: LeftEntry[] = [];
  const leftIdSet = new Set<number>();

  // Depth 1: placement matches fed by Round 1 losers
  for (const pm of placementMatches) {
    const tSrc = inferAnySource(pm.topSourceId, pm.source1 || pm.team1, 'loser', round1Ids);
    const bSrc = inferAnySource(pm.bottomSourceId, pm.source2 || pm.team2, 'loser', round1Ids);
    if (tSrc || bSrc) {
      leftEntries.push({ match: pm, depth: 1, topSrc: tSrc, botSrc: bSrc });
      leftIdSet.add(pm.matchId);
    }
  }

  // Depth 2+: placement matches fed by WINNERS of the previous left consolation round
  let prevDepthIds = new Set(leftEntries.map(e => e.match.matchId));
  let curDepth = 2;
  while (prevDepthIds.size > 0 && curDepth <= 5) {
    const nextDepthIds = new Set<number>();
    for (const pm of placementMatches) {
      if (leftIdSet.has(pm.matchId)) continue;
      const tSrc = inferAnySource(pm.topSourceId, pm.source1 || pm.team1, 'winner', prevDepthIds);
      const bSrc = inferAnySource(pm.bottomSourceId, pm.source2 || pm.team2, 'winner', prevDepthIds);
      if (tSrc || bSrc) {
        leftEntries.push({ match: pm, depth: curDepth, topSrc: tSrc, botSrc: bSrc });
        leftIdSet.add(pm.matchId);
        nextDepthIds.add(pm.matchId);
      }
    }
    prevDepthIds = nextDepthIds;
    curDepth++;
  }

  // Activate center-start compass layout when there is a real multi-match left losers tree (2+ matches)
  const useCenterStart = leftEntries.length >= 2;
  const numLeftCols = useCenterStart ? Math.max(...leftEntries.map(e => e.depth)) : 0;
  const xOffset = numLeftCols * (CARD_W + COL_GAP);

  // Shift winners-side nodes and byes right by numLeftCols
  for (const n of placed.values()) {
    n.col += numLeftCols;
    n.x += xOffset;
  }
  for (const b of byes) {
    b.col += numLeftCols;
    b.x += xOffset;
  }

  // Place left losers-tree nodes symmetrically from depth 1 -> numLeftCols
  const leftPlaced = new Map<number, PositionedMatch>();
  const leftColMinY = new Map<number, number>();
  if (useCenterStart) {
    for (let d = 1; d <= numLeftCols; d++) {
      const colIdx = numLeftCols - d;
      const x = colIdx * (CARD_W + COL_GAP);
      const entriesAtD = leftEntries
        .filter(e => e.depth === d)
        .map(e => {
          const tNode = e.topSrc ? (placed.get(e.topSrc) || leftPlaced.get(e.topSrc)) : undefined;
          const bNode = e.botSrc ? (placed.get(e.botSrc) || leftPlaced.get(e.botSrc)) : undefined;
          const idealCenter = tNode && bNode
            ? (tNode.centerY + bNode.centerY) / 2
            : (tNode?.centerY ?? bNode?.centerY ?? (HEADER_H + PAD_Y + CARD_H / 2));
          return { entry: e, idealY: idealCenter - CARD_H / 2 };
        })
        .sort((a, b) => a.idealY - b.idealY);

      for (const { entry, idealY } of entriesAtD) {
        const minY = leftColMinY.get(colIdx) ?? (HEADER_H + PAD_Y);
        const y = Math.max(idealY, minY);
        leftColMinY.set(colIdx, y + CARD_H + SLOT_GAP);
        leftPlaced.set(entry.match.matchId, {
          match: entry.match,
          col: colIdx,
          x,
          y,
          centerY: y + CARD_H / 2,
          side: 'left',
        });
      }
    }
  }

  const allNodes: PositionedMatch[] = [...leftPlaced.values(), ...placed.values()];
  const connectors: TreeConnector[] = [];

  // Right-flowing connectors (center -> right winners tree)
  for (const dst of placed.values()) {
    const src = sourcesOf.get(dst.match.matchId);
    if (!src) continue;
    const addConn = (fromId: number | null, slot: 'top' | 'bottom') => {
      if (!fromId) return;
      const from = placed.get(fromId);
      if (!from || from.col >= dst.col) return;
      const x1 = from.x + CARD_W;
      const y1 = from.centerY;
      const x2 = dst.x;
      const y2 = slot === 'top' ? dst.y + 37 : dst.y + 68;
      const midX = x2 - COL_GAP / 2;
      connectors.push({
        fromId,
        toId: dst.match.matchId,
        slot,
        x1,
        y1,
        midX,
        x2,
        y2,
        highlight: Boolean(from.match.hasUs || dst.match.hasUs),
      });
    };
    addConn(src.top, 'top');
    addConn(src.bottom, 'bottom');
  }

  // Left-flowing connectors (center -> left losers tree)
  if (useCenterStart) {
    for (const entry of leftEntries) {
      const dst = leftPlaced.get(entry.match.matchId);
      if (!dst) continue;
      const addLeftConn = (fromId: number | null, slot: 'top' | 'bottom') => {
        if (!fromId) return;
        const from = placed.get(fromId) || leftPlaced.get(fromId);
        if (!from || from.col <= dst.col) return;
        const x1 = from.x; // left edge of source
        const y1 = from.centerY;
        const x2 = dst.x + CARD_W; // right edge of destination
        const y2 = slot === 'top' ? dst.y + 37 : dst.y + 68;
        const midX = x2 + COL_GAP / 2;
        connectors.push({
          fromId,
          toId: dst.match.matchId,
          slot,
          x1,
          y1,
          midX,
          x2,
          y2,
          highlight: Boolean(from.match.hasUs || dst.match.hasUs),
        });
      };
      addLeftConn(entry.topSrc, 'top');
      addLeftConn(entry.botSrc, 'bottom');
    }
  }

  // BYE connectors
  for (const bye of byes) {
    const dst = placed.get(bye.targetMatchId);
    if (!dst) continue;
    const x1 = bye.x + CARD_W;
    const y1 = bye.centerY;
    const x2 = dst.x;
    const y2 = bye.slot === 'top' ? dst.y + 37 : dst.y + 68;
    const midX = x2 - COL_GAP / 2;
    connectors.push({
      fromId: bye.id,
      toId: dst.match.matchId,
      slot: bye.slot,
      x1,
      y1,
      midX,
      x2,
      y2,
      highlight: Boolean(dst.match.hasUs),
      isBye: true,
    });
  }

  const totalCols = numLeftCols + numRightCols;
  const width = totalCols * CARD_W + Math.max(0, totalCols - 1) * COL_GAP;
  const maxMatchBottom = allNodes.reduce((acc, n) => Math.max(acc, n.y + CARD_H), HEADER_H + CARD_H);
  const maxByeBottom = byes.reduce((acc, b) => Math.max(acc, b.y + BYE_H), 0);
  const height = Math.max(maxMatchBottom, maxByeBottom) + PAD_Y;

  const columnHeaders: BracketTreeLayout['columnHeaders'] = [];
  for (let d = numLeftCols; d >= 1; d--) {
    const colIdx = numLeftCols - d;
    columnHeaders.push({
      col: colIdx,
      x: colIdx * (CARD_W + COL_GAP),
      label: leftColumnLabel(d, numLeftCols),
      isFinal: false,
      side: 'left',
    });
  }
  winnersRounds.forEach((r, idx) => {
    const colIdx = numLeftCols + idx;
    const isFinal = idx === numRightCols - 1 && r.isChampPath;
    columnHeaders.push({
      col: colIdx,
      x: colIdx * (CARD_W + COL_GAP),
      label: useCenterStart && idx > 0 && !isFinal ? `${r.label} →` : r.label,
      isFinal,
      side: idx === 0 ? 'center' : 'right',
    });
  });

  const remainingPlacementMatches = useCenterStart
    ? placementMatches.filter(pm => !leftPlaced.has(pm.matchId) && placementById.has(pm.matchId))
    : placementMatches;

  return {
    nodes: allNodes,
    byes,
    connectors,
    width,
    height,
    columnHeaders,
    isCenterStart: useCenterStart,
    initialScrollX: useCenterStart ? xOffset : 0,
    remainingPlacementMatches,
  };
}
