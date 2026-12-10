// Turning a cut puzzle into an analysed, shuffled set of pieces with known ground truth.

import { extractPiece } from './edgeExtraction';
import type { Truth } from './assemble';
import type { JigsawPiece } from './jigsawShapes';
import type { Piece } from './pieceAnalysis';
import { rotateImage, type PlainImage } from './pixels';
import { shuffled } from './random';

export interface ScrambledPiece {
  piece: Piece;
  /** The pixels exactly as handed to the matcher (already turned if rotation is on). */
  image: PlainImage;
}

export interface ScrambledPuzzle {
  rows: number;
  cols: number;
  /** In shuffled order. */
  pieces: ScrambledPiece[];
  truth: Map<string, Truth>;
  rotated: boolean;
}

/**
 * Shuffle cut pieces (and optionally turn each by a random number of quarter turns),
 * hide where they came from behind neutral ids, and run edge extraction on each.
 * Pieces must have been cut with captureImageData and without the outline stroke.
 */
export function scramblePuzzle(
  cut: JigsawPiece[],
  rows: number,
  cols: number,
  random: () => number,
  rotate = false
): ScrambledPuzzle {
  const order = shuffled(cut, random);
  const truth = new Map<string, Truth>();
  const pieces = order.map((source, i) => {
    if (!source.image) throw new Error('Pieces need pixel data: cut with captureImageData.');
    const rotation = rotate ? Math.floor(random() * 4) : 0;
    const image = rotateImage(source.image, rotation);
    const id = 'P' + (i + 1);
    truth.set(id, { row: source.row, col: source.col, rotation });
    return { piece: extractPiece(image, id), image };
  });
  return { rows, cols, pieces, truth, rotated: rotate };
}
