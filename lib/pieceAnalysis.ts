// Core analysis logic — shape + colour scoring (non-brute-force)

export type EdgeType = 'flat' | 'tab' | 'blank';

export interface PieceEdge {
  type: EdgeType;
  colorProfile: number[]; // simplified colour samples along the edge
  contour: { x: number; y: number }[];
}

export interface Piece {
  id: string;
  edges: PieceEdge[];
  boundingBox: { x: number; y: number; width: number; height: number };
}

/**
 * Placeholder: score how well two edges might join.
 * Higher score = better candidate (shape complementarity + colour continuity).
 */
export function scoreEdgeJoin(edgeA: PieceEdge, edgeB: PieceEdge): number {
  // TODO: implement real shape complementarity + colour distance
  if (edgeA.type === 'flat' || edgeB.type === 'flat') return 0;
  if (edgeA.type === edgeB.type) return 0; // both tabs or both blanks

  // Simple placeholder scoring
  return Math.random() * 0.5 + 0.5;
}

/**
 * Return top candidate joins for a given piece (instead of exhaustive search).
 */
export function suggestJoins(piece: Piece, others: Piece[], topN = 5) {
  const suggestions: { otherId: string; edgeIndex: number; otherEdgeIndex: number; score: number }[] = [];

  for (const other of others) {
    if (other.id === piece.id) continue;
    piece.edges.forEach((edge, i) => {
      other.edges.forEach((otherEdge, j) => {
        const score = scoreEdgeJoin(edge, otherEdge);
        if (score > 0.4) {
          suggestions.push({ otherId: other.id, edgeIndex: i, otherEdgeIndex: j, score });
        }
      });
    });
  }

  return suggestions
    .sort((a, b) => b.score - a.score)
    .slice(0, topN);
}
