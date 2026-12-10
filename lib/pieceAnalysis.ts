// Matching engine: edge descriptors, edge-to-edge scoring and top-N suggestions.
//
// An edge is described independently of where the piece sits on the table:
//   * shape  - the outline between two corners, resampled to SAMPLES points by
//              arc length and expressed in the edge's own frame: u runs along the
//              corner-to-corner chord (0..1), v is the offset away from the piece
//              (positive = tab, negative = blank), both divided by the chord length.
//   * colour - Lab colour sampled just inside the outline at the same points.
//
// Because every edge is traced clockwise around its own piece, the two pieces that
// share a join see the same curve walked in opposite directions. Rotating one of
// the two descriptors by 180 degrees about (0.5, 0) and reversing the sample order
// therefore lays one on top of the other. That is the whole of the shape test.

import { labDistance, type Pt } from './pixels';

export type EdgeType = 'flat' | 'tab' | 'blank';

/** Number of points used for the shape and colour profiles of every edge. */
export const SAMPLES = 48;

export interface PieceEdge {
  type: EdgeType;
  /** Chord length (corner to corner) in pixels of the piece image. */
  length: number;
  /** Outline in edge-local coordinates: [u0, v0, u1, v1, ...], SAMPLES points. */
  shape: Float32Array;
  /** Lab colour just inside the outline: [L0, a0, b0, L1, ...], SAMPLES points. */
  colorProfile: Float32Array;
  /** The same outline points in piece-image pixel coordinates. */
  contour: Pt[];
}

export interface Piece {
  id: string;
  /** Clockwise from the top of the piece image: top, right, bottom, left. */
  edges: PieceEdge[];
  /** Corner points in piece-image pixels, clockwise from top-left. */
  corners: Pt[];
  boundingBox: { x: number; y: number; width: number; height: number };
}

// --- Scoring parameters -------------------------------------------------------

/**
 * Weights of the two evidence sources (they sum to 1).
 * Colour carries more weight: the shape of every knob is similar, so shape mostly
 * rules out clearly wrong partners and fine-tunes the order, while colour
 * continuity does most of the separating between the remaining candidates.
 */
export const WEIGHTS = { shape: 0.35, color: 0.65 } as const;

/** Mean shape distance (in chord lengths) at which the shape similarity drops to 0.5. */
export const SHAPE_SCALE = 0.035;
/** Mean Lab distance at which the colour similarity drops to 0.5. */
export const COLOR_SCALE = 12;
/** Joins whose chord lengths differ by more than this fraction are rejected. */
export const MAX_LENGTH_MISMATCH = 0.25;

/** Mean distance between edge A's outline and edge B's outline laid onto it, in chord lengths. */
export function shapeDistance(a: PieceEdge, b: PieceEdge): number {
  let sum = 0;
  for (let i = 0; i < SAMPLES; i++) {
    const j = SAMPLES - 1 - i;
    const du = a.shape[2 * i] - (1 - b.shape[2 * j]);
    const dv = a.shape[2 * i + 1] + b.shape[2 * j + 1];
    sum += Math.sqrt(du * du + dv * dv);
  }
  return sum / SAMPLES;
}

/** Mean Lab distance between edge A's colours and the colours facing them on edge B. */
export function colorDistance(a: PieceEdge, b: PieceEdge): number {
  let sum = 0;
  for (let i = 0; i < SAMPLES; i++) {
    const j = SAMPLES - 1 - i;
    sum += Math.min(60, labDistance(a.colorProfile, 3 * i, b.colorProfile, 3 * j));
  }
  return sum / SAMPLES;
}

/**
 * Score how well two edges join, from 0 (impossible) to 1 (perfect).
 *
 *   - flat edges never join anything; tab joins blank only
 *   - chord lengths must agree within MAX_LENGTH_MISMATCH
 *   - otherwise score = WEIGHTS.shape * shapeSim + WEIGHTS.color * colorSim, with
 *       shapeSim = 1 / (1 + (shapeDistance / SHAPE_SCALE)^2)
 *       colorSim = 1 / (1 + (colorDistance / COLOR_SCALE)^2)
 *
 * The score is symmetric: scoreEdgeJoin(a, b) === scoreEdgeJoin(b, a).
 */
export function scoreEdgeJoin(edgeA: PieceEdge, edgeB: PieceEdge): number {
  if (edgeA.type === 'flat' || edgeB.type === 'flat') return 0;
  if (edgeA.type === edgeB.type) return 0;
  const longest = Math.max(edgeA.length, edgeB.length);
  if (longest <= 0 || Math.abs(edgeA.length - edgeB.length) / longest > MAX_LENGTH_MISMATCH) return 0;

  const sd = shapeDistance(edgeA, edgeB) / SHAPE_SCALE;
  const cd = colorDistance(edgeA, edgeB) / COLOR_SCALE;
  const shapeSim = 1 / (1 + sd * sd);
  const colorSim = 1 / (1 + cd * cd);
  return WEIGHTS.shape * shapeSim + WEIGHTS.color * colorSim;
}

export interface JoinSuggestion {
  otherId: string;
  edgeIndex: number;
  otherEdgeIndex: number;
  score: number;
}

/** Edge indices (0 top, 1 right, 2 bottom, 3 left) of "other" that could face edge i of a piece. */
function partnerEdges(edgeIndex: number, allowRotation: boolean): number[] {
  return allowRotation ? [0, 1, 2, 3] : [(edgeIndex + 2) % 4];
}

/** Every candidate partner for one edge of one piece, best first. */
export function rankJoins(
  piece: Piece,
  edgeIndex: number,
  others: Piece[],
  allowRotation = false
): JoinSuggestion[] {
  const out: JoinSuggestion[] = [];
  const edge = piece.edges[edgeIndex];
  if (edge.type === 'flat') return out;
  for (const other of others) {
    if (other.id === piece.id) continue;
    for (const j of partnerEdges(edgeIndex, allowRotation)) {
      const score = scoreEdgeJoin(edge, other.edges[j]);
      if (score > 0) out.push({ otherId: other.id, edgeIndex, otherEdgeIndex: j, score });
    }
  }
  return out.sort((a, b) => b.score - a.score);
}

/**
 * Top candidate joins for a piece, over all of its edges (no exhaustive solve).
 * With allowRotation false the pieces are assumed to be upright, so a piece's
 * right edge is only compared with other pieces' left edges, and so on.
 */
export function suggestJoins(piece: Piece, others: Piece[], topN = 5, allowRotation = false): JoinSuggestion[] {
  const all: JoinSuggestion[] = [];
  for (let i = 0; i < 4; i++) all.push(...rankJoins(piece, i, others, allowRotation));
  return all.sort((a, b) => b.score - a.score).slice(0, topN);
}
