import { describe, expect, it } from 'vitest';
import { extractPiece } from '../lib/edgeExtraction';
import { createImage, rotateImage, type PlainImage } from '../lib/pixels';
import { buildPuzzle } from './helpers';

/**
 * A solid 40x40 square with optional rectangular knobs, on a 100x100 transparent canvas.
 * Like real knobs, they stay clear of the corners (the tab is shorter than its distance from the corner).
 */
function squarePiece(opts: { tabRight?: boolean; blankBottom?: boolean }): PlainImage {
  const img = createImage(100, 100);
  const fill = (x0: number, y0: number, x1: number, y1: number, on: boolean) => {
    for (let y = y0; y < y1; y++) {
      for (let x = x0; x < x1; x++) {
        const i = (y * 100 + x) * 4;
        img.data[i] = 180;
        img.data[i + 1] = 90;
        img.data[i + 2] = 30;
        img.data[i + 3] = on ? 255 : 0;
      }
    }
  };
  fill(30, 30, 70, 70, true);
  if (opts.tabRight) fill(70, 42, 78, 58, true);
  if (opts.blankBottom) fill(42, 56, 58, 70, false);
  return img;
}

describe('edge classification on hand-made shapes', () => {
  it('finds four flat sides and the right corners on a plain square', () => {
    const piece = extractPiece(squarePiece({}), 'plain');
    expect(piece.edges.map((e) => e.type)).toEqual(['flat', 'flat', 'flat', 'flat']);
    expect(piece.corners[0]).toEqual({ x: 30, y: 30 });
    expect(piece.corners[1]).toEqual({ x: 69, y: 30 });
    expect(piece.corners[2]).toEqual({ x: 69, y: 69 });
    expect(piece.corners[3]).toEqual({ x: 30, y: 69 });
    for (const e of piece.edges) expect(e.length).toBeCloseTo(39, 0);
  });

  it('calls a protruding bump a tab and a cut-in notch a blank', () => {
    const piece = extractPiece(squarePiece({ tabRight: true, blankBottom: true }), 'knobs');
    expect(piece.edges.map((e) => e.type)).toEqual(['flat', 'tab', 'blank', 'flat']);
  });

  it('measures how far the knob leaves the side, relative to the side length', () => {
    const piece = extractPiece(squarePiece({ tabRight: true }), 'tab');
    const v = Array.from(piece.edges[1].shape).filter((_, i) => i % 2 === 1);
    expect(Math.max(...v)).toBeGreaterThan(0.15);
    expect(Math.max(...v)).toBeLessThan(0.25);
    expect(Math.min(...v)).toBeGreaterThan(-0.05);
  });

  it('samples the colour just inside the outline', () => {
    const piece = extractPiece(squarePiece({}), 'colour');
    const lab = piece.edges[0].colorProfile;
    // every sample should be the same orange, so L is constant along the edge
    const ls = Array.from({ length: 48 }, (_, i) => lab[i * 3]);
    expect(Math.max(...ls) - Math.min(...ls)).toBeLessThan(0.5);
    expect(ls[10]).toBeGreaterThan(40);
    expect(ls[10]).toBeLessThan(60);
  });

  it('rejects an empty image', () => {
    expect(() => extractPiece(createImage(50, 50), 'empty')).toThrow();
  });

  it('ignores a stray speck away from the piece', () => {
    const img = squarePiece({ tabRight: true });
    for (let y = 5; y < 8; y++) for (let x = 5; x < 8; x++) img.data[(y * 100 + x) * 4 + 3] = 255;
    expect(extractPiece(img, 'speck').edges.map((e) => e.type)).toEqual(['flat', 'tab', 'flat', 'flat']);
  });
});

describe('edge classification on pieces cut by the real splitter', () => {
  const puzzle = buildPuzzle({ rows: 5, cols: 6, cell: 64, rotate: false });

  it("matches the splitter's own tab / blank / flat label for every side of every piece", () => {
    const names = ['top', 'right', 'bottom', 'left'] as const;
    let compared = 0;
    for (const { piece } of puzzle.pieces) {
      const t = puzzle.truth.get(piece.id)!;
      const source = puzzle.cut.find((c) => c.row === t.row && c.col === t.col)!;
      piece.edges.forEach((e, i) => {
        expect(e.type).toBe(source.edges[names[i]]);
        compared++;
      });
    }
    expect(compared).toBe(5 * 6 * 4);
  });

  it('gives each inner join exactly one tab and one blank', () => {
    let tabs = 0;
    let blanks = 0;
    for (const { piece } of puzzle.pieces) {
      for (const e of piece.edges) {
        if (e.type === 'tab') tabs++;
        if (e.type === 'blank') blanks++;
      }
    }
    expect(tabs).toBe(blanks);
    expect(tabs).toBe(5 * 5 + 4 * 6); // inner joins of a 5x6 grid
  });

  it('puts flat sides where the piece lies on the border (truth from the cut)', () => {
    for (const { piece } of puzzle.pieces) {
      const t = puzzle.truth.get(piece.id)!;
      const flat = piece.edges.map((e) => e.type === 'flat');
      expect(flat).toEqual([t.row === 0, t.col === 5, t.row === 4, t.col === 0]);
    }
  });

  it('classifies identically after the pieces are turned, with sides shifted accordingly', () => {
    const rotated = buildPuzzle({ rows: 5, cols: 6, cell: 64, rotate: true });
    const upright = new Map(
      puzzle.pieces.map(({ piece }) => {
        const t = puzzle.truth.get(piece.id)!;
        return [t.row + ',' + t.col, piece.edges.map((e) => e.type)] as const;
      })
    );
    for (const { piece } of rotated.pieces) {
      const t = rotated.truth.get(piece.id)!;
      const expected = upright.get(t.row + ',' + t.col)!;
      const got = piece.edges.map((e) => e.type);
      for (let e = 0; e < 4; e++) expect(got[(e + t.rotation) % 4]).toBe(expected[e]);
    }
  });

  it('is unchanged by rotating the same piece image', () => {
    const { piece, image } = puzzle.pieces[7];
    for (let k = 1; k < 4; k++) {
      const turned = extractPiece(rotateImage(image, k), 'x');
      for (let e = 0; e < 4; e++) expect(turned.edges[(e + k) % 4].type).toBe(piece.edges[e].type);
    }
  });
});
