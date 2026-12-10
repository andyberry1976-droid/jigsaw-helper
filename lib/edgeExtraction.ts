// Edge extraction from a piece image.
//
// Input is a plain RGBA image of one piece on a transparent background. Steps:
//   1. alpha mask (alpha >= 128), keep the largest connected blob
//   2. trace its outer outline (Moore-neighbour tracing), made clockwise
//   3. find the four corners: the outline points furthest in the four diagonal
//      directions (tabs and blanks never reach past the corners, so this holds
//      for any tab/blank combination)
//   4. cut the outline into four sides, smooth lightly, resample by arc length
//   5. per side: normalised shape profile, flat/tab/blank classification and Lab
//      colours sampled just inside the outline

import { rgbToLab, type PlainImage, type Pt } from './pixels';
import { SAMPLES, type EdgeType, type Piece, type PieceEdge } from './pieceAnalysis';

const ALPHA_THRESHOLD = 128;
/** A side counts as tab/blank when its outline leaves the chord by more than this many chord lengths. */
const MIN_KNOB_HEIGHT = 0.06;
/** Smallest sensible piece (pixels along a side). Below this the outline is too coarse to classify. */
const MIN_SIDE_LENGTH = 12;

/** Binary mask of the largest opaque blob. */
function largestBlobMask(img: PlainImage): { mask: Uint8Array; count: number } {
  const { width: w, height: h, data } = img;
  const opaque = new Uint8Array(w * h);
  for (let i = 0; i < w * h; i++) opaque[i] = data[i * 4 + 3] >= ALPHA_THRESHOLD ? 1 : 0;

  const label = new Int32Array(w * h);
  const stack = new Int32Array(w * h);
  let best = 0;
  let bestSize = 0;
  let next = 0;
  for (let start = 0; start < w * h; start++) {
    if (!opaque[start] || label[start]) continue;
    next++;
    let size = 0;
    let sp = 0;
    stack[sp++] = start;
    label[start] = next;
    while (sp > 0) {
      const p = stack[--sp];
      size++;
      const x = p % w;
      const y = (p - x) / w;
      if (x > 0 && opaque[p - 1] && !label[p - 1]) (label[p - 1] = next), (stack[sp++] = p - 1);
      if (x < w - 1 && opaque[p + 1] && !label[p + 1]) (label[p + 1] = next), (stack[sp++] = p + 1);
      if (y > 0 && opaque[p - w] && !label[p - w]) (label[p - w] = next), (stack[sp++] = p - w);
      if (y < h - 1 && opaque[p + w] && !label[p + w]) (label[p + w] = next), (stack[sp++] = p + w);
    }
    if (size > bestSize) {
      bestSize = size;
      best = next;
    }
  }
  const mask = new Uint8Array(w * h);
  for (let i = 0; i < w * h; i++) mask[i] = label[i] === best && best > 0 ? 1 : 0;
  return { mask, count: bestSize };
}

// Clockwise on screen (y down): E, SE, S, SW, W, NW, N, NE.
const DIRS: ReadonlyArray<readonly [number, number]> = [
  [1, 0], [1, 1], [0, 1], [-1, 1], [-1, 0], [-1, -1], [0, -1], [1, -1],
];

/** Outer outline of the blob as pixel coordinates, in order (Moore-neighbour tracing). */
function traceOutline(mask: Uint8Array, w: number, h: number): Pt[] {
  const at = (x: number, y: number) => x >= 0 && y >= 0 && x < w && y < h && mask[y * w + x] === 1;
  let sx = -1;
  let sy = -1;
  for (let i = 0; i < w * h && sx < 0; i++) {
    if (mask[i]) {
      sx = i % w;
      sy = Math.floor(i / w);
    }
  }
  if (sx < 0) return [];

  const pts: Pt[] = [{ x: sx, y: sy }];
  let cx = sx;
  let cy = sy;
  let back = 4; // we "arrived" from the west, which is background for the first pixel in raster order
  let firstNext = -1;
  const limit = 4 * w * h + 16;
  for (let step = 0; step < limit; step++) {
    let found = -1;
    for (let k = 1; k <= 8; k++) {
      const d = (back + k) % 8;
      if (at(cx + DIRS[d][0], cy + DIRS[d][1])) {
        found = d;
        break;
      }
    }
    if (found < 0) break; // isolated pixel
    const nx = cx + DIRS[found][0];
    const ny = cy + DIRS[found][1];
    if (cx === sx && cy === sy) {
      const key = ny * w + nx;
      if (firstNext < 0) firstNext = key;
      else if (key === firstNext) break; // back at the start, about to repeat the first move
    }
    // The pixel checked just before the hit is background; it becomes the new backtrack.
    const px = cx + DIRS[(found + 7) % 8][0];
    const py = cy + DIRS[(found + 7) % 8][1];
    const dx = px - nx;
    const dy = py - ny;
    back = DIRS.findIndex(([ax, ay]) => ax === dx && ay === dy);
    cx = nx;
    cy = ny;
    pts.push({ x: cx, y: cy });
  }
  // The loop pushes the start again just before it stops; drop the duplicate.
  const last = pts[pts.length - 1];
  if (pts.length > 1 && last.x === sx && last.y === sy) pts.pop();
  return pts;
}

function signedArea(pts: Pt[]): number {
  let a = 0;
  for (let i = 0; i < pts.length; i++) {
    const p = pts[i];
    const q = pts[(i + 1) % pts.length];
    a += p.x * q.y - q.x * p.y;
  }
  return a / 2;
}

/** Index of the middle of the run of tied extreme indices (ties are contiguous on a clean outline). */
function middleOfTies(indices: number[], n: number): number {
  if (indices.length === 1) return indices[0];
  let bigGap = -1;
  let gapAt = 0;
  for (let k = 0; k < indices.length; k++) {
    const nextIdx = indices[(k + 1) % indices.length];
    const gap = (nextIdx - indices[k] + n) % n;
    if (gap > bigGap) {
      bigGap = gap;
      gapAt = (k + 1) % indices.length;
    }
  }
  const run = Array.from({ length: indices.length }, (_, k) => indices[(gapAt + k) % indices.length]);
  return run[Math.floor(run.length / 2)];
}

function extremeIndex(pts: Pt[], score: (p: Pt) => number, sign: 1 | -1): number {
  let best = -Infinity;
  let ties: number[] = [];
  pts.forEach((p, i) => {
    const s = sign * score(p);
    if (s > best) {
      best = s;
      ties = [i];
    } else if (s === best) ties.push(i);
  });
  return middleOfTies(ties, pts.length);
}

/** Moving average along an open chain; the end points stay where they are. */
function smoothChain(chain: Pt[], radius: number): Pt[] {
  return chain.map((_, i) => {
    if (i === 0 || i === chain.length - 1) return chain[i];
    const r = Math.min(radius, i, chain.length - 1 - i);
    let sx = 0;
    let sy = 0;
    for (let k = -r; k <= r; k++) {
      sx += chain[i + k].x;
      sy += chain[i + k].y;
    }
    return { x: sx / (2 * r + 1), y: sy / (2 * r + 1) };
  });
}

/** SAMPLES points evenly spaced by arc length along an open chain, end points included. */
function resample(chain: Pt[], count: number): Pt[] {
  const cum = [0];
  for (let i = 1; i < chain.length; i++) {
    cum.push(cum[i - 1] + Math.hypot(chain[i].x - chain[i - 1].x, chain[i].y - chain[i - 1].y));
  }
  const total = cum[cum.length - 1];
  const out: Pt[] = [];
  let seg = 1;
  for (let k = 0; k < count; k++) {
    const target = (total * k) / (count - 1);
    while (seg < chain.length - 1 && cum[seg] < target) seg++;
    const span = cum[seg] - cum[seg - 1];
    const f = span > 0 ? (target - cum[seg - 1]) / span : 0;
    out.push({
      x: chain[seg - 1].x + (chain[seg].x - chain[seg - 1].x) * f,
      y: chain[seg - 1].y + (chain[seg].y - chain[seg - 1].y) * f,
    });
  }
  return out;
}

/** Lab colour a few pixels inside the outline at point p, whose outward normal is (nx, ny). */
function sampleInside(img: PlainImage, p: Pt, nx: number, ny: number, inset: number): [number, number, number] | null {
  let r = 0;
  let g = 0;
  let b = 0;
  let count = 0;
  for (const depth of [inset, inset * 1.75]) {
    const x = Math.round(p.x - nx * depth);
    const y = Math.round(p.y - ny * depth);
    if (x < 0 || y < 0 || x >= img.width || y >= img.height) continue;
    const i = (y * img.width + x) * 4;
    if (img.data[i + 3] < 200) continue;
    r += img.data[i];
    g += img.data[i + 1];
    b += img.data[i + 2];
    count++;
  }
  return count === 0 ? null : rgbToLab(r / count, g / count, b / count);
}

function buildEdge(img: PlainImage, chain: Pt[], corners: [Pt, Pt]): PieceEdge {
  const [c0, c1] = corners;
  const length = Math.hypot(c1.x - c0.x, c1.y - c0.y);
  const smoothed = smoothChain(chain, 2);
  smoothed[0] = c0;
  smoothed[smoothed.length - 1] = c1;
  const pts = resample(smoothed, SAMPLES);

  // Edge frame: e along the chord, n pointing out of the piece (clockwise tracing).
  const ex = (c1.x - c0.x) / length;
  const ey = (c1.y - c0.y) / length;
  const shape = new Float32Array(SAMPLES * 2);
  let maxOut = 0;
  let maxIn = 0;
  pts.forEach((p, i) => {
    const rx = p.x - c0.x;
    const ry = p.y - c0.y;
    const u = (rx * ex + ry * ey) / length;
    const v = (rx * ey - ry * ex) / length;
    shape[2 * i] = u;
    shape[2 * i + 1] = v;
    maxOut = Math.max(maxOut, v);
    maxIn = Math.max(maxIn, -v);
  });

  const threshold = Math.max(MIN_KNOB_HEIGHT, 2 / length);
  let type: EdgeType = 'flat';
  if (maxOut > threshold && maxOut >= maxIn) type = 'tab';
  else if (maxIn > threshold) type = 'blank';

  const inset = Math.max(1.5, 0.03 * length);
  const colorProfile = new Float32Array(SAMPLES * 3);
  let previous: [number, number, number] | null = null;
  const lab: ([number, number, number] | null)[] = pts.map((p, i) => {
    const a = pts[Math.max(0, i - 1)];
    const b = pts[Math.min(SAMPLES - 1, i + 1)];
    const tl = Math.hypot(b.x - a.x, b.y - a.y) || 1;
    const nx = (b.y - a.y) / tl; // outward normal of a clockwise outline
    const ny = -(b.x - a.x) / tl;
    return sampleInside(img, p, nx, ny, inset);
  });
  // Fill rare gaps with the nearest sample that worked.
  lab.forEach((v, i) => {
    if (v) previous = v;
    else {
      const ahead = lab.slice(i + 1).find((q) => q !== null) ?? null;
      lab[i] = previous ?? ahead ?? [50, 0, 0];
    }
  });
  lab.forEach((v, i) => {
    colorProfile[3 * i] = v![0];
    colorProfile[3 * i + 1] = v![1];
    colorProfile[3 * i + 2] = v![2];
  });

  return { type, length, shape, colorProfile, contour: pts };
}

/**
 * Analyse one piece image. Returns the four edges clockwise from the top of the
 * image, the four corners, and the bounding box of the piece.
 * Throws if the image has no usable piece in it.
 */
export function extractPiece(img: PlainImage, id: string): Piece {
  const { mask, count } = largestBlobMask(img);
  if (count < MIN_SIDE_LENGTH * MIN_SIDE_LENGTH) throw new Error('No piece found in the image (too little opaque area).');

  let outline = traceOutline(mask, img.width, img.height);
  if (outline.length < 4 * MIN_SIDE_LENGTH) throw new Error('Piece outline is too small to analyse.');
  if (signedArea(outline) < 0) outline = outline.reverse(); // make it clockwise on screen

  const n = outline.length;
  const tl = extremeIndex(outline, (p) => p.x + p.y, -1);
  const tr = extremeIndex(outline, (p) => p.x - p.y, 1);
  const br = extremeIndex(outline, (p) => p.x + p.y, 1);
  const bl = extremeIndex(outline, (p) => p.x - p.y, -1);
  const idx = [tl, tr, br, bl];
  for (let k = 0; k < 4; k++) {
    const gap = (idx[(k + 1) % 4] - idx[k] + n) % n;
    if (gap < MIN_SIDE_LENGTH) throw new Error('Could not find four corners (is the piece rotated by a non-right angle?).');
  }
  const total = idx.reduce((s, _, k) => s + ((idx[(k + 1) % 4] - idx[k] + n) % n), 0);
  if (total !== n) throw new Error('Corners are not in clockwise order.');

  const corners = idx.map((i) => outline[i]);
  const edges: PieceEdge[] = [];
  for (let k = 0; k < 4; k++) {
    const from = idx[k];
    const len = (idx[(k + 1) % 4] - from + n) % n;
    const chain: Pt[] = [];
    for (let s = 0; s <= len; s++) chain.push(outline[(from + s) % n]);
    edges.push(buildEdge(img, chain, [corners[k], corners[(k + 1) % 4]]));
  }

  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const p of outline) {
    minX = Math.min(minX, p.x);
    minY = Math.min(minY, p.y);
    maxX = Math.max(maxX, p.x);
    maxY = Math.max(maxY, p.y);
  }
  return { id, edges, corners, boundingBox: { x: minX, y: minY, width: maxX - minX + 1, height: maxY - minY + 1 } };
}
