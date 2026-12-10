// Browser-only drawing helpers for the solver page.

import type { Assembly, AssemblyAccuracy } from './assemble';
import { TAB_MARGIN_RATIO } from './jigsawShapes';
import type { Piece } from './pieceAnalysis';
import { rotateImage, rotatePoint, type PlainImage } from './pixels';

export function imageToCanvas(img: PlainImage): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = img.width;
  canvas.height = img.height;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas is not supported in this browser.');
  const data = ctx.createImageData(img.width, img.height);
  data.data.set(img.data);
  ctx.putImageData(data, 0, 0);
  return canvas;
}

export function imageToDataUrl(img: PlainImage): string {
  return imageToCanvas(img).toDataURL('image/png');
}

/** Typical side length of a cell, taken from the middle of the measured chord lengths. */
export function typicalCellSize(pieces: Piece[]): number {
  const lengths = pieces.flatMap((p) => p.edges.map((e) => e.length)).sort((a, b) => a - b);
  return lengths.length ? lengths[Math.floor(lengths.length / 2)] : 1;
}

export interface RenderInput {
  assembly: Assembly;
  pieces: { piece: Piece; image: PlainImage }[];
  cellSize: number;
  /** Colour each cell green / red by whether the right piece is in it. */
  correctness?: AssemblyAccuracy | null;
}

/** Draw the assembled grid. Each piece is turned upright and centred on its cell. */
export function drawAssembly(canvas: HTMLCanvasElement, input: RenderInput): void {
  const { assembly, pieces, cellSize: cs, correctness } = input;
  const pad = cs * TAB_MARGIN_RATIO;
  canvas.width = Math.ceil(assembly.cols * cs + 2 * pad);
  canvas.height = Math.ceil(assembly.rows * cs + 2 * pad);
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  ctx.fillStyle = '#f4f4f4';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  const byId = new Map(pieces.map((p) => [p.piece.id, p]));

  for (let r = 0; r < assembly.rows; r++) {
    for (let c = 0; c < assembly.cols; c++) {
      const placement = assembly.grid[r][c];
      if (!placement) continue;
      const entry = byId.get(placement.id);
      if (!entry) continue;
      const upright = rotateImage(entry.image, placement.rotation);
      const corners = entry.piece.corners.map((p) =>
        rotatePoint(p, entry.image.width, entry.image.height, placement.rotation)
      );
      const cx = corners.reduce((s, p) => s + p.x, 0) / 4;
      const cy = corners.reduce((s, p) => s + p.y, 0) / 4;
      ctx.drawImage(imageToCanvas(upright), pad + (c + 0.5) * cs - cx, pad + (r + 0.5) * cs - cy);
    }
  }

  if (correctness) {
    for (let r = 0; r < assembly.rows; r++) {
      for (let c = 0; c < assembly.cols; c++) {
        ctx.fillStyle = correctness.cellCorrect[r][c] ? 'rgba(0, 170, 60, 0.12)' : 'rgba(220, 0, 0, 0.35)';
        ctx.fillRect(pad + c * cs, pad + r * cs, cs, cs);
      }
    }
  }
}
