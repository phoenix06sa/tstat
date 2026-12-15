// Pure coordinate & connector layout engine for the AES-style left-to-right
// visual bracket tree. Handles full power-of-2 trees (2, 4, 8, 16) as well as
// bye brackets (3, 6, 12 teams) with collision-free vertical positioning.

import type { ActiveBracketMatch, ActiveBracketRound } from '@/components/tracker/types';

export const CARD_W = 232;
export const CARD_H = 104;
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

export interface TreeConnector {
  fromId: number;
  toId: number;
  slot: 'top' | 'bottom';
  x1: number;
  y1: number;
  midX: number;
  x2: number;
  y2: number;
  highlight: boolean;
}

export interface BracketTreeLayout {
  nodes: PositionedMatch[];
  connectors: TreeConnector[];
  width: number;
  height: number;
  columnHeaders: { col: number; x: number; label: string; isFinal: boolean }[];
}

export function computeBracketTreeLayout(winnersRounds: ActiveBracketRound[]): BracketTreeLayout {
  if (!winnersRounds || winnersRounds.length === 0) {
    return { nodes: [], connectors: [], width: 0, height: 0, columnHeaders: [] };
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

  const visit = (id: number, stack = new Set<number>()): PositionedMatch => {
    if (placed.has(id)) return placed.get(id)!;
    if (stack.has(id)) return placeAt(id, nextLeafY);
    stack.add(id);

    const src = sourcesOf.get(id) || { top: null, bottom: null };
    const topNode = src.top ? visit(src.top, stack) : null;
    const botNode = src.bottom ? visit(src.bottom, stack) : null;

    let desiredY: number;
    if (topNode && botNode) {
      desiredY = (topNode.centerY + botNode.centerY) / 2 - CARD_H / 2;
    } else if (topNode) {
      desiredY = topNode.y;
    } else if (botNode) {
      desiredY = botNode.y;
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

  const width = numCols * CARD_W + Math.max(0, numCols - 1) * COL_GAP;
  const maxBottom = nodes.reduce((acc, n) => Math.max(acc, n.y + CARD_H), HEADER_H + CARD_H);
  const height = maxBottom + PAD_Y;

  const columnHeaders = winnersRounds.map((r, col) => ({
    col,
    x: col * (CARD_W + COL_GAP),
    label: r.label,
    isFinal: col === numCols - 1 && r.isChampPath,
  }));

  return { nodes, connectors, width, height, columnHeaders };
}
