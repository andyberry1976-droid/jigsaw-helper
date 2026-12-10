import { describe, expect, it } from 'vitest';
import { evaluateSuggestions } from '../lib/assemble';
import {
  COLOR_SCALE,
  SAMPLES,
  WEIGHTS,
  rankJoins,
  scoreEdgeJoin,
  suggestJoins,
  type PieceEdge,
} from '../lib/pieceAnalysis';
import { buildPuzzle } from './helpers';

const puzzle = buildPuzzle({ rows: 6, cols: 8, cell: 64 });
const pieces = puzzle.pieces.map((p) => p.piece);
const byId = new Map(pieces.map((p) => [p.id, p]));
const at = (row: number, col: number) => {
  for (const [id, t] of Array.from(puzzle.truth.entries())) if (t.row === row && t.col === col) return byId.get(id)!;
  throw new Error('no piece');
};

/** The edge that would fit 'edge' perfectly: same curve and colours seen from the other side. */
function perfectPartner(edge: PieceEdge): PieceEdge {
  const shape = new Float32Array(SAMPLES * 2);
  const colorProfile = new Float32Array(SAMPLES * 3);
  for (let i = 0; i < SAMPLES; i++) {
    const j = SAMPLES - 1 - i;
    shape[2 * i] = 1 - edge.shape[2 * j];
    shape[2 * i + 1] = -edge.shape[2 * j + 1];
    colorProfile.set(edge.colorProfile.slice(3 * j, 3 * j + 3), 3 * i);
  }
  return {
    type: edge.type === 'tab' ? 'blank' : 'tab',
    length: edge.length,
    shape,
    colorProfile,
    contour: [],
  };
}

describe('scoreEdgeJoin: rules', () => {
  const tab = pieces.flatMap((p) => p.edges).find((e) => e.type === 'tab')!;
  const flat = pieces.flatMap((p) => p.edges).find((e) => e.type === 'flat')!;

  it('weights add up to one', () => {
    expect(WEIGHTS.shape + WEIGHTS.color).toBeCloseTo(1, 10);
  });

  it('never joins a flat side to anything', () => {
    const blank = perfectPartner(tab);
    expect(scoreEdgeJoin(flat, blank)).toBe(0);
    expect(scoreEdgeJoin(blank, flat)).toBe(0);
    expect(scoreEdgeJoin(flat, flat)).toBe(0);
  });

  it('never joins tab to tab or blank to blank', () => {
    expect(scoreEdgeJoin(tab, tab)).toBe(0);
    const blank = perfectPartner(tab);
    expect(scoreEdgeJoin(blank, blank)).toBe(0);
  });

  it('gives a perfect partner the top score of 1', () => {
    expect(scoreEdgeJoin(tab, perfectPartner(tab))).toBeCloseTo(1, 5);
  });

  it('is symmetric, repeatable, and stays within 0..1', () => {
    for (const a of pieces.slice(0, 12)) {
      for (const b of pieces.slice(12, 24)) {
        for (let i = 0; i < 4; i++) {
          for (let j = 0; j < 4; j++) {
            const s = scoreEdgeJoin(a.edges[i], b.edges[j]);
            expect(s).toBeCloseTo(scoreEdgeJoin(b.edges[j], a.edges[i]), 12);
            expect(s).toBe(scoreEdgeJoin(a.edges[i], b.edges[j]));
            expect(s).toBeGreaterThanOrEqual(0);
            expect(s).toBeLessThanOrEqual(1);
          }
        }
      }
    }
  });

  it('scores a join lower when the colours stop matching', () => {
    const partner = perfectPartner(tab);
    const shifted = { ...partner, colorProfile: partner.colorProfile.map((v, i) => (i % 3 === 0 ? v + COLOR_SCALE : v)) };
    const much = { ...partner, colorProfile: partner.colorProfile.map((v, i) => (i % 3 === 0 ? v + 4 * COLOR_SCALE : v)) };
    const s0 = scoreEdgeJoin(tab, partner);
    const s1 = scoreEdgeJoin(tab, shifted);
    const s2 = scoreEdgeJoin(tab, much);
    expect(s1).toBeLessThan(s0);
    expect(s2).toBeLessThan(s1);
    // colour alone cannot push the score below the shape share
    expect(s2).toBeGreaterThanOrEqual(WEIGHTS.shape - 1e-6);
  });

  it('scores a join lower when the knob is shifted along the side', () => {
    const partner = perfectPartner(tab);
    const moved = { ...partner, shape: partner.shape.map((v, i) => (i % 2 === 0 ? v + 0.08 : v)) };
    expect(scoreEdgeJoin(tab, moved)).toBeLessThan(scoreEdgeJoin(tab, partner));
  });

  it('rejects sides of very different length', () => {
    const partner = perfectPartner(tab);
    expect(scoreEdgeJoin(tab, { ...partner, length: tab.length * 2 })).toBe(0);
  });
});

describe('scoring real neighbours against wrong pieces', () => {
  it('the true right-hand neighbour outscores the average wrong candidate, for every piece', () => {
    let checked = 0;
    for (let r = 0; r < 6; r++) {
      for (let c = 0; c < 7; c++) {
        const a = at(r, c);
        const truePartner = at(r, c + 1);
        const trueScore = scoreEdgeJoin(a.edges[1], truePartner.edges[3]);
        const wrong = pieces
          .filter((p) => p.id !== a.id && p.id !== truePartner.id)
          .map((p) => scoreEdgeJoin(a.edges[1], p.edges[3]))
          .filter((s) => s > 0);
        const mean = wrong.reduce((s, v) => s + v, 0) / wrong.length;
        expect(trueScore).toBeGreaterThan(mean);
        checked++;
      }
    }
    expect(checked).toBe(42);
  });

  it('the true downward neighbour outscores the average wrong candidate, for every piece', () => {
    for (let r = 0; r < 5; r++) {
      for (let c = 0; c < 8; c++) {
        const a = at(r, c);
        const truePartner = at(r + 1, c);
        const trueScore = scoreEdgeJoin(a.edges[2], truePartner.edges[0]);
        const wrong = pieces
          .filter((p) => p.id !== a.id && p.id !== truePartner.id)
          .map((p) => scoreEdgeJoin(a.edges[2], p.edges[0]))
          .filter((s) => s > 0);
        expect(trueScore).toBeGreaterThan(wrong.reduce((s, v) => s + v, 0) / wrong.length);
      }
    }
  });

  it('ranks the true partner first for at least 90% of true joins, and in the top 5 for 98%', () => {
    const stats = evaluateSuggestions(pieces, puzzle.truth, false, 5);
    expect(stats.pairs).toBe(6 * 7 + 5 * 8);
    expect(stats.top1Rate).toBeGreaterThanOrEqual(0.9);
    expect(stats.topNRate).toBeGreaterThanOrEqual(0.98);
  });

  it('works for turned pieces too, when any side may join any side', () => {
    const turned = buildPuzzle({ rows: 6, cols: 8, cell: 64, rotate: true });
    const stats = evaluateSuggestions(
      turned.pieces.map((p) => p.piece),
      turned.truth,
      true,
      5
    );
    expect(stats.top1Rate).toBeGreaterThanOrEqual(0.9);
    expect(stats.topNRate).toBeGreaterThanOrEqual(0.98);
  });
});

describe('suggestions', () => {
  const a = at(2, 3);

  it('returns at most topN joins, best first, never with the piece itself', () => {
    const s = suggestJoins(a, pieces, 5);
    expect(s.length).toBeLessThanOrEqual(5);
    for (let i = 1; i < s.length; i++) expect(s[i - 1].score).toBeGreaterThanOrEqual(s[i].score);
    expect(s.every((x) => x.otherId !== a.id && x.score > 0)).toBe(true);
  });

  it('for upright pieces only pairs opposite sides (right with left, top with bottom, ...)', () => {
    for (const s of suggestJoins(a, pieces, 40, false)) expect(s.otherEdgeIndex).toBe((s.edgeIndex + 2) % 4);
  });

  it('allows any side with any side when rotation is allowed', () => {
    const sides = new Set(suggestJoins(a, pieces, 500, true).map((s) => (s.otherEdgeIndex - s.edgeIndex + 4) % 4));
    expect(sides.size).toBeGreaterThan(1);
  });

  it('gives nothing for a flat side', () => {
    const corner = at(0, 0);
    expect(corner.edges[0].type).toBe('flat');
    expect(rankJoins(corner, 0, pieces)).toEqual([]);
  });

  it('puts the true right-hand neighbour first for this piece', () => {
    const ranked = rankJoins(a, 1, pieces);
    expect(ranked[0].otherId).toBe(at(2, 4).id);
  });
});
