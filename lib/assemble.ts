// Greedy assembler and accuracy measures.
//
// The assembler needs no search over all arrangements. It works best-first:
//   1. seed the top-left cell with a corner piece (two flat sides); the most
//      promising few seeds are each run through steps 2-3 and the arrangement with
//      the best total join score is kept,
//   2. repeatedly look at every empty cell that touches a placed piece, find the
//      best unused piece for it (mean score of the joins with its placed
//      neighbours, only pieces whose flat sides fit the cell's position on the
//      border), and place the single most convincing (cell, piece) pair, where
//      "convincing" also rewards a clear lead over the runner-up piece,
//   3. continue until the grid is full.
// Optionally pieces may be turned by quarter turns while being placed.

import { scoreEdgeJoin, rankJoins, type Piece, type PieceEdge } from './pieceAnalysis';

/** A piece in a grid cell. rotation = quarter turns clockwise applied to the piece as it was given. */
export interface Placement {
  id: string;
  rotation: number;
}

export interface Assembly {
  rows: number;
  cols: number;
  grid: (Placement | null)[][];
}

export interface AssembleOptions {
  /** Try the four quarter turns of every piece (default false: pieces are upright). */
  allowRotation?: boolean;
}

/** Added to a candidate's mean join score for every extra placed neighbour (more evidence, more trust). */
export const NEIGHBOUR_BONUS = 0.05;
/**
 * Cells are ranked by score + CONFIDENCE_WEIGHT * (score - runner-up score), so a
 * piece that clearly beats the alternatives is placed before an ambiguous one.
 */
export const CONFIDENCE_WEIGHT = 2;

/** The edge that faces direction slot (0 top, 1 right, 2 bottom, 3 left) once a piece is turned by rotation. */
function edgeAt(piece: Piece, slot: number, rotation: number): PieceEdge {
  return piece.edges[(slot - rotation + 8) % 4];
}

export function assemble(pieces: Piece[], rows: number, cols: number, options: AssembleOptions = {}): Assembly {
  const n = pieces.length;
  if (n !== rows * cols) throw new Error('Expected ' + rows * cols + ' pieces for a ' + rows + 'x' + cols + ' grid, got ' + n + '.');
  const rotations = options.allowRotation ? [0, 1, 2, 3] : [0];

  const cache = new Map<number, number>();
  const join = (ai: number, aSlot: number, aRot: number, bi: number, bSlot: number, bRot: number): number => {
    const ea = (aSlot - aRot + 8) % 4;
    const eb = (bSlot - bRot + 8) % 4;
    let ka = ai * 4 + ea;
    let kb = bi * 4 + eb;
    if (ka > kb) [ka, kb] = [kb, ka];
    const key = ka * 4 * n + kb;
    let v = cache.get(key);
    if (v === undefined) {
      v = scoreEdgeJoin(pieces[ai].edges[ea], pieces[bi].edges[eb]);
      cache.set(key, v);
    }
    return v;
  };

  const cellOf = (r: number, c: number) => r * cols + c;

  /** Does turning piece i by rot give flat sides exactly where the cell sits on the border? */
  const fitsBorder = (i: number, rot: number, r: number, c: number): boolean => {
    const expectFlat = [r === 0, c === cols - 1, r === rows - 1, c === 0];
    for (let slot = 0; slot < 4; slot++) {
      if ((edgeAt(pieces[i], slot, rot).type === 'flat') !== expectFlat[slot]) return false;
    }
    return true;
  };

  // --- candidate seeds for the top-left cell ------------------------------------------
  // Without rotation there is normally exactly one. With rotation every corner piece
  // can sit top-left (turned so its flat sides face up and left), but only the two
  // that fit the grid's proportions lead to a sensible picture, so the best few are
  // all tried and the finished grid with the highest total join score is kept.
  const seeds: { index: number; rotation: number; score: number }[] = [];
  for (let i = 0; i < n; i++) {
    for (const rot of rotations) {
      if (!fitsBorder(i, rot, 0, 0)) continue;
      let score = 0;
      const best = (slotMine: number, slotTheirs: number, r: number, c: number) => {
        let top = 0;
        for (let j = 0; j < n; j++) {
          if (j === i) continue;
          for (const rj of rotations) {
            if (!fitsBorder(j, rj, r, c)) continue;
            top = Math.max(top, join(i, slotMine, rot, j, slotTheirs, rj));
          }
        }
        return top;
      };
      if (cols > 1) score += best(1, 3, 0, 1);
      if (rows > 1) score += best(2, 0, 1, 0);
      seeds.push({ index: i, rotation: rot, score });
    }
  }
  if (seeds.length === 0) {
    // No piece has the right flat sides (damaged input): use the piece with most flat sides.
    let bestFlats = -1;
    for (let i = 0; i < n; i++) {
      for (const rot of rotations) {
        const flats = [0, 3].filter((s) => edgeAt(pieces[i], s, rot).type === 'flat').length;
        if (flats > bestFlats) {
          bestFlats = flats;
          seeds.length = 0;
          seeds.push({ index: i, rotation: rot, score: 0 });
        }
      }
    }
  }
  seeds.sort((a, b) => b.score - a.score);

  type Cell = { index: number; rotation: number } | null;
  type Best = { index: number; rotation: number; score: number; priority: number } | null;

  /** Fill the whole grid best-first from one seed. */
  const runFrom = (seed: { index: number; rotation: number }): { placed: Cell[]; total: number } => {
    const placed: Cell[] = new Array(rows * cols).fill(null);
    const used = new Array(n).fill(false);

    /** Mean join score of piece i (turned by rot) in cell (r, c) against the neighbours already placed. */
    const fitScore = (i: number, rot: number, r: number, c: number): number => {
      let sum = 0;
      let count = 0;
      const look = (nr: number, nc: number, mySlot: number, theirSlot: number) => {
        if (nr < 0 || nc < 0 || nr >= rows || nc >= cols) return;
        const other = placed[cellOf(nr, nc)];
        if (!other) return;
        sum += join(i, mySlot, rot, other.index, theirSlot, other.rotation);
        count++;
      };
      look(r - 1, c, 0, 2);
      look(r, c + 1, 1, 3);
      look(r + 1, c, 2, 0);
      look(r, c - 1, 3, 1);
      return count ? sum / count + NEIGHBOUR_BONUS * (count - 1) : 0;
    };

    placed[cellOf(0, 0)] = { index: seed.index, rotation: seed.rotation };
    used[seed.index] = true;
    const bestForCell = new Map<number, Best>();

    const findBest = (r: number, c: number): Best => {
      for (const strict of [true, false]) {
        let best: Best = null;
        let second = 0;
        for (let i = 0; i < n; i++) {
          if (used[i]) continue;
          for (const rot of rotations) {
            if (strict && !fitsBorder(i, rot, r, c)) continue;
            const score = fitScore(i, rot, r, c);
            if (!best || score > best.score) {
              if (best) second = Math.max(second, best.score);
              best = { index: i, rotation: rot, score, priority: 0 };
            } else second = Math.max(second, score);
          }
        }
        if (best) {
          best.priority = best.score + CONFIDENCE_WEIGHT * (best.score - second);
          return best;
        }
      }
      return null;
    };

    for (let filled = 1; filled < rows * cols; filled++) {
      let pick: { cell: number; best: NonNullable<Best> } | null = null;
      for (let r = 0; r < rows; r++) {
        for (let c = 0; c < cols; c++) {
          const cell = cellOf(r, c);
          if (placed[cell]) continue;
          const touches = [[r - 1, c], [r + 1, c], [r, c - 1], [r, c + 1]].some(
            ([nr, nc]) => nr >= 0 && nc >= 0 && nr < rows && nc < cols && placed[cellOf(nr, nc)]
          );
          if (!touches) continue;
          let best = bestForCell.get(cell);
          if (best === undefined || (best && used[best.index])) {
            best = findBest(r, c);
            bestForCell.set(cell, best);
          }
          if (best && (!pick || best.priority > pick.best.priority)) pick = { cell, best };
        }
      }
      if (!pick) break;
      placed[pick.cell] = { index: pick.best.index, rotation: pick.best.rotation };
      used[pick.best.index] = true;
      // Neighbours of the new piece have new evidence, so their cached best is stale.
      const pr = Math.floor(pick.cell / cols);
      const pc = pick.cell % cols;
      for (const [nr, nc] of [[pr - 1, pc], [pr + 1, pc], [pr, pc - 1], [pr, pc + 1]]) {
        if (nr >= 0 && nc >= 0 && nr < rows && nc < cols) bestForCell.delete(cellOf(nr, nc));
      }
    }

    // Total join score over every pair of neighbouring cells.
    let total = 0;
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        const p = placed[cellOf(r, c)];
        if (!p) continue;
        const right = c + 1 < cols ? placed[cellOf(r, c + 1)] : null;
        const below = r + 1 < rows ? placed[cellOf(r + 1, c)] : null;
        if (right) total += join(p.index, 1, p.rotation, right.index, 3, right.rotation);
        if (below) total += join(p.index, 2, p.rotation, below.index, 0, below.rotation);
      }
    }
    return { placed, total };
  };

  let winner: { placed: Cell[]; total: number } | null = null;
  for (const seed of seeds.slice(0, options.allowRotation ? 4 : 2)) {
    const run = runFrom(seed);
    if (!winner || run.total > winner.total) winner = run;
  }
  const placed = winner!.placed;

  const grid: (Placement | null)[][] = [];
  for (let r = 0; r < rows; r++) {
    grid.push(
      Array.from({ length: cols }, (_, c) => {
        const p = placed[cellOf(r, c)];
        return p ? { id: pieces[p.index].id, rotation: p.rotation } : null;
      })
    );
  }
  return { rows, cols, grid };
}

// --- Accuracy against ground truth ---------------------------------------------------

/** Where a piece really belongs, and how many quarter turns clockwise it was turned before being handed over. */
export interface Truth {
  row: number;
  col: number;
  rotation: number;
}

export interface AssemblyAccuracy {
  correct: number;
  total: number;
  /** 0..1 */
  accuracy: number;
  /** For each assembled cell: is the right piece in it, turned the right way? */
  cellCorrect: boolean[][];
  /**
   * The assembler cannot know which way up the finished picture is meant to be, so
   * the truth is compared in whichever of the (up to four) turns of the whole
   * picture fits best. 0 means it came out the right way up.
   */
  pictureTurns: number;
}

export function evaluateAssembly(
  assembly: Assembly,
  truth: ReadonlyMap<string, Truth>,
  dims: { rows: number; cols: number },
  allowRotation = false
): AssemblyAccuracy {
  let best: AssemblyAccuracy | null = null;
  const turnsToTry = allowRotation ? [0, 1, 2, 3] : [0];
  for (const g of turnsToTry) {
    const cells = new Map<string, { r: number; c: number; rotation: number }>();
    truth.forEach((t, id) => {
      let r = t.row;
      let c = t.col;
      let rr = dims.rows;
      let cc = dims.cols;
      for (let k = 0; k < g; k++) {
        const nr = c;
        const nc = rr - 1 - r;
        r = nr;
        c = nc;
        [rr, cc] = [cc, rr];
      }
      cells.set(id, { r, c, rotation: (((g - t.rotation) % 4) + 4) % 4 });
    });
    const gr = g % 2 === 0 ? dims.rows : dims.cols;
    const gc = g % 2 === 0 ? dims.cols : dims.rows;
    if (gr !== assembly.rows || gc !== assembly.cols) continue;

    const cellCorrect = assembly.grid.map((row) => row.map(() => false));
    let correct = 0;
    for (let r = 0; r < assembly.rows; r++) {
      for (let c = 0; c < assembly.cols; c++) {
        const p = assembly.grid[r][c];
        if (!p) continue;
        const want = cells.get(p.id);
        if (want && want.r === r && want.c === c && want.rotation === (((p.rotation % 4) + 4) % 4)) {
          cellCorrect[r][c] = true;
          correct++;
        }
      }
    }
    const total = assembly.rows * assembly.cols;
    const result = { correct, total, accuracy: total ? correct / total : 0, cellCorrect, pictureTurns: g };
    if (!best || result.correct > best.correct) best = result;
  }
  if (!best) {
    const total = assembly.rows * assembly.cols;
    return { correct: 0, total, accuracy: 0, cellCorrect: assembly.grid.map((row) => row.map(() => false)), pictureTurns: 0 };
  }
  return best;
}

export interface SuggestionStats {
  /** True neighbouring pairs examined (each pair counted once per direction: right and down). */
  pairs: number;
  /** How many had the true partner ranked first among all candidates. */
  top1: number;
  /** ... within the first topN. */
  topN: number;
  top1Rate: number;
  topNRate: number;
}

/**
 * How good are the per-edge suggestions? For every pair of pieces that really are
 * neighbours, rank the true partner among all other pieces' candidate edges.
 */
export function evaluateSuggestions(
  pieces: Piece[],
  truth: ReadonlyMap<string, Truth>,
  allowRotation = false,
  topN = 5
): SuggestionStats {
  const byCell = new Map<string, Piece>();
  truth.forEach((t, id) => {
    const piece = pieces.find((p) => p.id === id);
    if (piece) byCell.set(t.row + ',' + t.col, piece);
  });
  let pairs = 0;
  let top1 = 0;
  let inTop = 0;
  const check = (a: Piece, b: Piece, aOriginalEdge: number, bOriginalEdge: number) => {
    const ta = truth.get(a.id)!;
    const tb = truth.get(b.id)!;
    // An edge that was edge e of the upright piece sits at index e + turns in the image handed over.
    const ea = (aOriginalEdge + ta.rotation) % 4;
    const eb = (bOriginalEdge + tb.rotation) % 4;
    const ranked = rankJoins(a, ea, pieces, allowRotation);
    const at = ranked.findIndex((s) => s.otherId === b.id && s.otherEdgeIndex === eb);
    pairs++;
    if (at === 0) top1++;
    if (at >= 0 && at < topN) inTop++;
  };
  truth.forEach((t, id) => {
    const a = pieces.find((p) => p.id === id);
    if (!a) return;
    const right = byCell.get(t.row + ',' + (t.col + 1));
    if (right) check(a, right, 1, 3);
    const below = byCell.get(t.row + 1 + ',' + t.col);
    if (below) check(a, below, 2, 0);
  });
  return { pairs, top1, topN: inTop, top1Rate: pairs ? top1 / pairs : 0, topNRate: pairs ? inTop / pairs : 0 };
}

/**
 * Is edge aEdge of piece a really joined to edge bEdge of piece b in the true layout?
 * Edge indices refer to the images as handed over (0 top, 1 right, 2 bottom, 3 left).
 */
export function isTrueJoin(
  truth: ReadonlyMap<string, Truth>,
  aId: string,
  aEdge: number,
  bId: string,
  bEdge: number
): boolean {
  const ta = truth.get(aId);
  const tb = truth.get(bId);
  if (!ta || !tb) return false;
  const originalA = (aEdge - ta.rotation + 8) % 4; // which side of the upright piece this is
  const originalB = (bEdge - tb.rotation + 8) % 4;
  const step = [[-1, 0], [0, 1], [1, 0], [0, -1]][originalA];
  return tb.row === ta.row + step[0] && tb.col === ta.col + step[1] && originalB === (originalA + 2) % 4;
}
