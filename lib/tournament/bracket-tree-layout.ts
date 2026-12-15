// Pure coordinate & connector layout engine for the AES-style left-to-right
// visual bracket tree. Handles full power-of-2 trees (2, 4, 8, 16) as well as
// bye brackets (3, 6, 12 teams) with explicit Round 1 BYE slots and
// collision-free vertical positioning.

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
  columnHeaders: { col: number; x: number; label: string; isFinal: boolean }[];
}

export function computeBracketTreeLayout(winnersRounds: ActiveBracketRound[]): BracketTreeLayout {
  if (!winnersRounds || winnersRounds.length === 0) {
    return { nodes: [], byes: [], connectors: [], width: 0, height: 0, columnHeaders: [] };
  }

  const numCols = winnersRounds.length;
  const colOf = new Map<number, number>();
  const matchById = new Map<number, ActiveBracketMatch>();

  winnersRounds.forEach((round, col) => {
    for (const m of round.matches) {
      matchById.set(m.matchId, m);
      colOf.set(m.matchId, col);
    }
  });

  // Also infer source links from "Winner of Match N" text if topSourceId/bottomSourceId wasn't explicitly set
  const matchByNum = new Map<number, number>();
  for (const m of matchById.values()) {
    const mm = (m.matchName || '').match(/Match\s+(\d+)/i);
    if (mm) matchByNum.set(Number(mm[1]), m.matchId);
  }
  const inferSource = (explicit: number | null | undefined, text: string): number | null => {
    if (explicit && matchById.has(explicit)) return explicit;
    const mm = (text || '').match(/^Winner\s+of\s+Match\s+(\d+)/i);
    if (mm) {
      const id = matchByNum.get(Number(mm[1]));
      if (id && matchById.has(id)) return id;
    }
    return null;
  };

  const sourcesOf = new Map<number, { top: number | null; bottom: number | null }>();
  const isReferenced = new Set<number>();
  for (const m of matchById.values()) {
    const top = inferSource(m.topSourceId, m.team1);
    const bottom = inferSource(m.bottomSourceId, m.team2);
    sourcesOf.set(m.matchId, { top, bottom });
    if (top) isReferenced.add(top);
    if (bottom) isReferenced.add(bottom);
  }

  // Roots are matches in the final column (or any unreferenced winners-side match)
  const roots: number[] = [];
  for (const m of winnersRounds[numCols - 1].matches) roots.push(m.matchId);
  for (let c = numCols - 2; c >= 0; c--) {
    for (const m of winnersRounds[c].matches) {
      if (!isReferenced.has(m.matchId) && !roots.includes(m.matchId)) roots.push(m.matchId);
    }
  }

  const placed = new Map<number, PositionedMatch>();
  const byes: PositionedBye[] = [];
  const colNextMinY = new Array<number>(numCols).fill(HEADER_H + PAD_Y);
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

    // Top side: either a real feeder match, or an explicit BYE slot when bottom has a feeder
    let topCenterY: number | null = null;
    let botCenterY: number | null = null;

    if (src.top && src.bottom) {
      const topNode = visit(src.top, stack);
      const botNode = visit(src.bottom, stack);
      topCenterY = topNode.centerY;
      botCenterY = botNode.centerY;
    } else if (!src.top && src.bottom && col > 0) {
      // Top seed has a BYE -> draw BYE slot ABOVE the bottom feeder match (matches AES!)
      const bye = placeBye(m, col, 'top', nextLeafY);
      const botNode = visit(src.bottom, stack);
      topCenterY = bye.centerY;
      botCenterY = botNode.centerY;
    } else if (src.top && !src.bottom && col > 0) {
      // Bottom seed has a BYE -> draw top feeder first, then BYE slot BELOW it (matches AES!)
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
  for (let c = 0; c < numCols; c++) {
    for (const m of winnersRounds[c].matches) {
      if (!placed.has(m.matchId)) visit(m.matchId);
    }
  }

  const nodes = [...placed.values()];
  const connectors: TreeConnector[] = [];

  for (const dst of nodes) {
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

  // Add connectors from BYE slots into their Round 2 destination matches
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

  const width = numCols * CARD_W + Math.max(0, numCols - 1) * COL_GAP;
  const maxMatchBottom = nodes.reduce((acc, n) => Math.max(acc, n.y + CARD_H), HEADER_H + CARD_H);
  const maxByeBottom = byes.reduce((acc, b) => Math.max(acc, b.y + BYE_H), 0);
  const height = Math.max(maxMatchBottom, maxByeBottom) + PAD_Y;

  const columnHeaders = winnersRounds.map((r, col) => ({
    col,
    x: col * (CARD_W + COL_GAP),
    label: r.label,
    isFinal: col === numCols - 1 && r.isChampPath,
  }));

  return { nodes, byes, connectors, width, height, columnHeaders };
}
