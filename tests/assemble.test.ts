import { describe, expect, it } from 'vitest';
import {
  assemble,
  evaluateAssembly,
  isTrueJoin,
  type Assembly,
  type Truth,
} from '../lib/assemble';
import { buildPuzzle, cutPicture, syntheticPicture } from './helpers';
import { createImage } from '../lib/pixels';
import { scramblePuzzle } from '../lib/puzzle';
import { seededRandom } from '../lib/random';

function solve(opts: Parameters<typeof buildPuzzle>[0]) {
  const pz = buildPuzzle(opts);
  const rotate = opts.rotate ?? false;
  const assembly = assemble(
    pz.pieces.map((p) => p.piece),
    opts.rows,
    opts.cols,
    { allowRotation: rotate }
  );
  return { pz, assembly, acc: evaluateAssembly(assembly, pz.truth, opts, rotate) };
}

describe('end to end: cut with the splitter, shuffle, read edges, match, assemble', () => {
  it('rebuilds an upright 6x8 puzzle', () => {
    const { acc } = solve({ rows: 6, cols: 8, cell: 64 });
    expect(acc.total).toBe(48);
    expect(acc.accuracy).toBeGreaterThanOrEqual(0.95);
  });

  it('rebuilds a 10x12 puzzle with smaller pieces', () => {
    const { acc } = solve({ rows: 10, cols: 12, cell: 48 });
    expect(acc.accuracy).toBeGreaterThanOrEqual(0.9);
  });

  it('rebuilds puzzles cut from other pictures and with other shapes', () => {
    for (const seed of [2, 3, 4]) {
      const { acc } = solve({ rows: 6, cols: 8, cell: 64, pictureSeed: seed, shapeSeed: seed + 20, shuffleSeed: seed + 40 });
      expect(acc.accuracy).toBeGreaterThanOrEqual(0.9);
    }
  });

  it('rebuilds a puzzle whose pieces were also turned by random quarter turns', () => {
    const { acc } = solve({ rows: 6, cols: 8, cell: 64, rotate: true });
    expect(acc.accuracy).toBeGreaterThanOrEqual(0.95);
  });

  it('rebuilds a turned 5x5 puzzle even if the picture comes out turned', () => {
    const { acc } = solve({ rows: 5, cols: 5, cell: 64, rotate: true, shuffleSeed: 5 });
    expect(acc.accuracy).toBeGreaterThanOrEqual(0.9);
  });

  it('handles one-row and one-column puzzles and a single piece', () => {
    expect(solve({ rows: 1, cols: 6, cell: 64 }).acc.accuracy).toBeGreaterThanOrEqual(0.8);
    expect(solve({ rows: 6, cols: 1, cell: 64 }).acc.accuracy).toBeGreaterThanOrEqual(0.8);
    expect(solve({ rows: 1, cols: 1, cell: 64 }).acc.accuracy).toBe(1);
  });

  it('places every piece exactly once', () => {
    const { pz, assembly } = solve({ rows: 6, cols: 8, cell: 64 });
    const ids = assembly.grid.flat().map((p) => p!.id).sort();
    expect(ids).toEqual(pz.pieces.map((p) => p.piece.id).sort());
  });

  it('is much better than chance (a random layout gets about 1 piece in 48 right)', () => {
    const { pz } = solve({ rows: 6, cols: 8, cell: 64 });
    const ids = pz.pieces.map((p) => p.piece.id);
    const random = seededRandom(3);
    let best = 0;
    for (let k = 0; k < 20; k++) {
      const order = [...ids].sort(() => random() - 0.5);
      const grid = Array.from({ length: 6 }, (_, r) => Array.from({ length: 8 }, (_, c) => ({ id: order[r * 8 + c], rotation: 0 })));
      best = Math.max(best, evaluateAssembly({ rows: 6, cols: 8, grid }, pz.truth, { rows: 6, cols: 8 }).accuracy);
    }
    expect(best).toBeLessThan(0.2);
  });

  it('shape alone is enough to rebuild a blank grey picture (colour gives no clues there)', () => {
    const grey = createImage(8 * 64, 6 * 64);
    for (let i = 0; i < grey.data.length; i += 4) grey.data.set([128, 128, 128, 255], i);
    const cut = cutPicture(grey, 6, 8, 1);
    const pz = scramblePuzzle(cut, 6, 8, seededRandom(99));
    const assembly = assemble(pz.pieces.map((p) => p.piece), 6, 8);
    expect(evaluateAssembly(assembly, pz.truth, { rows: 6, cols: 8 }).accuracy).toBeGreaterThanOrEqual(0.9);
  });

  it('refuses a piece count that does not fill the grid', () => {
    const pz = buildPuzzle({ rows: 3, cols: 3, cell: 64 });
    expect(() => assemble(pz.pieces.slice(1).map((p) => p.piece), 3, 3)).toThrow();
  });
});

describe('evaluateAssembly', () => {
  const truth = new Map<string, Truth>();
  const grid: Assembly['grid'] = [];
  for (let r = 0; r < 2; r++) {
    grid.push([]);
    for (let c = 0; c < 3; c++) {
      const id = 'p' + r + c;
      truth.set(id, { row: r, col: c, rotation: 0 });
      grid[r].push({ id, rotation: 0 });
    }
  }
  const dims = { rows: 2, cols: 3 };

  it('scores a perfect layout 100%', () => {
    const acc = evaluateAssembly({ rows: 2, cols: 3, grid }, truth, dims);
    expect(acc.accuracy).toBe(1);
    expect(acc.correct).toBe(6);
    expect(acc.cellCorrect.flat().every(Boolean)).toBe(true);
  });

  it('counts two swapped pieces as two mistakes', () => {
    const swapped = grid.map((row) => row.map((p) => ({ ...p! })));
    [swapped[0][0], swapped[1][2]] = [swapped[1][2], swapped[0][0]];
    const acc = evaluateAssembly({ rows: 2, cols: 3, grid: swapped }, truth, dims);
    expect(acc.correct).toBe(4);
    expect(acc.accuracy).toBeCloseTo(4 / 6, 10);
    expect(acc.cellCorrect[0][0]).toBe(false);
  });

  it('counts a piece in the right cell but turned the wrong way as wrong', () => {
    const wrongTurn = grid.map((row) => row.map((p) => ({ ...p! })));
    wrongTurn[0][1].rotation = 1;
    expect(evaluateAssembly({ rows: 2, cols: 3, grid: wrongTurn }, truth, dims, true).correct).toBe(5);
  });

  it('accepts the whole picture being turned 180 degrees when rotation is allowed', () => {
    const turned: Assembly['grid'] = [
      [grid[1][2], grid[1][1], grid[1][0]],
      [grid[0][2], grid[0][1], grid[0][0]],
    ].map((row) => row.map((p) => ({ id: p!.id, rotation: 2 })));
    const allowed = evaluateAssembly({ rows: 2, cols: 3, grid: turned }, truth, dims, true);
    expect(allowed.accuracy).toBe(1);
    expect(allowed.pictureTurns).toBe(2);
    expect(evaluateAssembly({ rows: 2, cols: 3, grid: turned }, truth, dims, false).accuracy).toBe(0);
  });

  it('accepts a 90 degree turn of a non-square picture as a 3x2 grid', () => {
    // turning the 2x3 picture clockwise: cell (r, c) goes to (c, 1 - r); pieces are turned once too
    const turned: Assembly['grid'] = [[null, null], [null, null], [null, null]];
    for (let r = 0; r < 2; r++) for (let c = 0; c < 3; c++) turned[c][1 - r] = { id: 'p' + r + c, rotation: 1 };
    const acc = evaluateAssembly({ rows: 3, cols: 2, grid: turned }, truth, dims, true);
    expect(acc.accuracy).toBe(1);
    expect(acc.pictureTurns).toBe(1);
  });
});

describe('isTrueJoin', () => {
  const truth = new Map<string, Truth>([
    ['a', { row: 0, col: 0, rotation: 0 }],
    ['b', { row: 0, col: 1, rotation: 0 }],
    ['c', { row: 1, col: 0, rotation: 1 }],
  ]);

  it('knows that a right side joins the left side of the piece to its right', () => {
    expect(isTrueJoin(truth, 'a', 1, 'b', 3)).toBe(true);
    expect(isTrueJoin(truth, 'b', 3, 'a', 1)).toBe(true);
    expect(isTrueJoin(truth, 'a', 1, 'b', 1)).toBe(false);
    expect(isTrueJoin(truth, 'a', 2, 'b', 0)).toBe(false);
  });

  it('follows a piece that was turned once: its top side now faces right', () => {
    // c was turned a quarter turn clockwise, so its original top (edge 0) is now index 1
    expect(isTrueJoin(truth, 'a', 2, 'c', 1)).toBe(true);
    expect(isTrueJoin(truth, 'a', 2, 'c', 0)).toBe(false);
  });
});

// keeps the unused-import linter quiet if helpers change
void syntheticPicture;
