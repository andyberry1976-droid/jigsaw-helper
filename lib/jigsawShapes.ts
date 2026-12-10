// Interlocking jigsaw piece shapes.
//
// Overview
// --------
// 1. Edge generation: the puzzle is a rows x cols grid. Every *internal* grid line
//    segment between two neighbouring cells gets one shared edge description
//    (EdgeCurve): a random direction (tab to one side or the other), plus small
//    random jitter of the knob's position along the edge and of its size. Outer
//    border edges are flat. Because both neighbours read the same EdgeCurve, one
//    piece gets a tab and the other gets the matching blank.
//
// 2. Knob profile: each edge is described in edge-local coordinates (t, d):
//      t = position along the edge, 0 at the canonical start, 1 at the canonical end
//      d = perpendicular offset, as a fraction of the edge length
//    The canonical direction is left->right for horizontal edges and top->bottom
//    for vertical edges. Positive d points down (horizontal edges) or right
//    (vertical edges). The knob itself is a sequence of cubic Bezier curves that
//    form the classic profile: straight run, shoulder, narrow neck, rounded head,
//    neck, shoulder, straight run. No polygons.
//
// 3. Mirroring for neighbours: a piece outline is traced clockwise:
//      top edge    left->right  (canonical)   outward = up    = -d
//      right edge  top->bottom  (canonical)   outward = right = +d
//      bottom edge right->left  (reversed)    outward = down  = +d
//      left edge   bottom->top  (reversed)    outward = left  = -d
//    A reversed edge uses the same curve traversed backwards (each cubic Bezier is
//    reversed by swapping its endpoints and control points), so the two pieces
//    sharing an edge follow exactly the same curve, just in opposite directions.
//    Whether an edge is a tab or a blank for a given piece depends on whether the
//    knob bulges outward (tab) or inward (blank) for that piece.
//
// Each piece reports its own edge types ('flat' | 'tab' | 'blank', see lib/pieceAnalysis.ts)
// so tests can compare them with what the image-based edge extraction finds.

import type { EdgeType } from './pieceAnalysis';
import type { PlainImage } from './pixels';

type Pt = { x: number; y: number };

/** A segment of an edge in edge-local (t, d) coordinates. */
type LocalSegment =
  | { kind: 'L'; to: [number, number] }
  | { kind: 'C'; cp1: [number, number]; cp2: [number, number]; to: [number, number] };

/** A segment of an edge in image pixel coordinates. */
type Segment =
  | { kind: 'L'; to: Pt }
  | { kind: 'C'; cp1: Pt; cp2: Pt; to: Pt };

/**
 * Classic jigsaw knob profile, traced left to right, knob pointing to +d.
 * The head top reaches d = 0.25; the neck pinches in to give the interlocking
 * undercut. Straight runs before t = 0.38 and after t = 0.62.
 */
const KNOB_PROFILE: LocalSegment[] = [
  { kind: 'L', to: [0.38, 0] },
  // left shoulder -> left side of neck
  { kind: 'C', cp1: [0.42, 0.0], cp2: [0.36, 0.04], to: [0.385, 0.07] },
  // left side of neck -> left bulge of head
  { kind: 'C', cp1: [0.41, 0.1], cp2: [0.33, 0.1], to: [0.33, 0.16] },
  // left bulge -> top of head
  { kind: 'C', cp1: [0.33, 0.22], cp2: [0.43, 0.25], to: [0.5, 0.25] },
  // top of head -> right bulge
  { kind: 'C', cp1: [0.57, 0.25], cp2: [0.67, 0.22], to: [0.67, 0.16] },
  // right bulge -> right side of neck
  { kind: 'C', cp1: [0.67, 0.1], cp2: [0.59, 0.1], to: [0.615, 0.07] },
  // right side of neck -> right shoulder
  { kind: 'C', cp1: [0.64, 0.04], cp2: [0.58, 0.0], to: [0.62, 0] },
  { kind: 'L', to: [1, 0] },
];

const FLAT_PROFILE: LocalSegment[] = [{ kind: 'L', to: [1, 0] }];

/** Maximum perpendicular reach of KNOB_PROFILE (top of the head). */
const PROFILE_HEAD_HEIGHT = 0.25;
/** Knob height as a fraction of the smaller neighbouring cell dimension. */
const KNOB_HEIGHT_RATIO = 0.2;
/** Transparent margin around each cell, as a fraction of the cell size (per side). */
export const TAB_MARGIN_RATIO = 0.25;

/** Shared description of one grid edge. */
export interface EdgeCurve {
  /** 0 = flat border; +1 = knob towards +d (down / right); -1 = knob towards -d (up / left). */
  sign: -1 | 0 | 1;
  /** Knob centre along the edge (0..1, canonical direction). */
  center: number;
  /** Knob size multiplier. */
  scale: number;
}

export interface EdgeGrid {
  rows: number;
  cols: number;
  /** horizontal[line][col]: horizontal grid line 'line' (0..rows), column 'col'. */
  horizontal: EdgeCurve[][];
  /** vertical[row][line]: vertical grid line 'line' (0..cols), row 'row'. */
  vertical: EdgeCurve[][];
}

export interface JigsawPiece {
  row: number; // 0-based
  col: number; // 0-based
  dataUrl: string; // PNG with transparent background ('' when dataUrls is switched off)
  /** Raw RGBA pixels of the piece, present when the cut was asked to capture them. */
  image?: PlainImage;
  width: number; // exported canvas size (cell + margins)
  height: number;
  /** Edge types of this piece, clockwise from the top, from this piece's point of view. */
  edges: { top: EdgeType; right: EdgeType; bottom: EdgeType; left: EdgeType };
}

export interface JigsawSplitResult {
  pieces: JigsawPiece[];
  /** Outlines of all pieces drawn over the full image (assembled preview). */
  previewDataUrl: string;
  edges: EdgeGrid;
}

const FLAT_EDGE: EdgeCurve = { sign: 0, center: 0.5, scale: 1 };

/**
 * Edge generation: create a shared EdgeCurve for every grid edge.
 * Outer border lines are flat; internal edges randomly point one way or the other,
 * with small jitter in knob position (+/- 0.04) and size (0.9x .. 1.1x).
 */
export function generateEdges(rows: number, cols: number, random: () => number = Math.random): EdgeGrid {
  const makeInternal = (): EdgeCurve => ({
    sign: random() < 0.5 ? 1 : -1,
    center: 0.5 + (random() - 0.5) * 0.08,
    scale: 0.9 + random() * 0.2,
  });

  const horizontal: EdgeCurve[][] = [];
  for (let line = 0; line <= rows; line++) {
    const isBorder = line === 0 || line === rows;
    horizontal.push(Array.from({ length: cols }, () => (isBorder ? { ...FLAT_EDGE } : makeInternal())));
  }
  const vertical: EdgeCurve[][] = [];
  for (let row = 0; row < rows; row++) {
    vertical.push(
      Array.from({ length: cols + 1 }, (_, line) => (line === 0 || line === cols ? { ...FLAT_EDGE } : makeInternal()))
    );
  }
  return { rows, cols, horizontal, vertical };
}

/** Apply knob position/size jitter to a local profile point (endpoints stay fixed). */
function jitterPoint([t, d]: [number, number], edge: EdgeCurve, isEndpoint: boolean): [number, number] {
  if (isEndpoint) return [t, d];
  return [edge.center + (t - 0.5) * edge.scale, d * edge.scale];
}

/**
 * Build the segments of one edge in image coordinates, in canonical direction.
 * start/end are the canonical start/end corners; perp is the unit vector for +d;
 * knobUnit converts profile d into pixels.
 */
function edgeSegments(edge: EdgeCurve, start: Pt, end: Pt, perp: Pt, knobUnit: number): { from: Pt; segs: Segment[] } {
  const profile = edge.sign === 0 ? FLAT_PROFILE : KNOB_PROFILE;
  const map = ([t, d]: [number, number], isEndpoint: boolean): Pt => {
    const [tt, dd] = jitterPoint([t, d], edge, isEndpoint);
    const off = dd * edge.sign * knobUnit;
    return {
      x: start.x + (end.x - start.x) * tt + perp.x * off,
      y: start.y + (end.y - start.y) * tt + perp.y * off,
    };
  };
  const segs: Segment[] = profile.map((s, i) => {
    const isLast = i === profile.length - 1;
    if (s.kind === 'L') return { kind: 'L', to: map(s.to, isLast) };
    return { kind: 'C', cp1: map(s.cp1, false), cp2: map(s.cp2, false), to: map(s.to, isLast) };
  });
  return { from: start, segs };
}

/** Reverse a segment chain (used when a piece traces an edge against its canonical direction). */
function reverseSegments(from: Pt, segs: Segment[]): { from: Pt; segs: Segment[] } {
  const starts: Pt[] = [from];
  for (const s of segs) starts.push(s.to);
  const out: Segment[] = [];
  for (let i = segs.length - 1; i >= 0; i--) {
    const s = segs[i];
    const newEnd = starts[i];
    if (s.kind === 'L') out.push({ kind: 'L', to: newEnd });
    else out.push({ kind: 'C', cp1: s.cp2, cp2: s.cp1, to: newEnd });
  }
  return { from: starts[starts.length - 1], segs: out };
}

function appendSegments(path: Path2D, segs: Segment[], offset: Pt) {
  for (const s of segs) {
    if (s.kind === 'L') path.lineTo(s.to.x - offset.x, s.to.y - offset.y);
    else
      path.bezierCurveTo(
        s.cp1.x - offset.x,
        s.cp1.y - offset.y,
        s.cp2.x - offset.x,
        s.cp2.y - offset.y,
        s.to.x - offset.x,
        s.to.y - offset.y
      );
  }
}

/** Grid line positions (floating point so neighbouring pieces share exact corners). */
function gridLines(parts: number, size: number): number[] {
  return Array.from({ length: parts + 1 }, (_, i) => (i * size) / parts);
}

interface Geometry {
  xs: number[];
  ys: number[];
}

/** The four edges of piece (row, col), each already oriented clockwise. */
function pieceEdges(edges: EdgeGrid, g: Geometry, row: number, col: number) {
  const x0 = g.xs[col];
  const x1 = g.xs[col + 1];
  const y0 = g.ys[row];
  const y1 = g.ys[row + 1];
  const cellW = x1 - x0;
  const cellH = y1 - y0;

  // Knob pixel size: profile head (0.25) maps to KNOB_HEIGHT_RATIO of the smaller cell side.
  const knobUnit = (KNOB_HEIGHT_RATIO / PROFILE_HEAD_HEIGHT) * Math.min(cellW, cellH);

  const top = edges.horizontal[row][col];
  const bottom = edges.horizontal[row + 1][col];
  const left = edges.vertical[row][col];
  const right = edges.vertical[row][col + 1];

  const topSeg = edgeSegments(top, { x: x0, y: y0 }, { x: x1, y: y0 }, { x: 0, y: 1 }, knobUnit);
  const rightSeg = edgeSegments(right, { x: x1, y: y0 }, { x: x1, y: y1 }, { x: 1, y: 0 }, knobUnit);
  const bottomCanon = edgeSegments(bottom, { x: x0, y: y1 }, { x: x1, y: y1 }, { x: 0, y: 1 }, knobUnit);
  const bottomSeg = reverseSegments(bottomCanon.from, bottomCanon.segs);
  const leftCanon = edgeSegments(left, { x: x0, y: y0 }, { x: x0, y: y1 }, { x: 1, y: 0 }, knobUnit);
  const leftSeg = reverseSegments(leftCanon.from, leftCanon.segs);

  // Edge type from this piece's point of view: knob bulging outward = tab.
  const topType: EdgeType = top.sign === 0 ? 'flat' : top.sign === -1 ? 'tab' : 'blank';
  const bottomType: EdgeType = bottom.sign === 0 ? 'flat' : bottom.sign === 1 ? 'tab' : 'blank';
  const leftType: EdgeType = left.sign === 0 ? 'flat' : left.sign === -1 ? 'tab' : 'blank';
  const rightType: EdgeType = right.sign === 0 ? 'flat' : right.sign === 1 ? 'tab' : 'blank';

  return {
    chains: [topSeg, rightSeg, bottomSeg, leftSeg],
    types: { top: topType, right: rightType, bottom: bottomType, left: leftType },
    cell: { x0, y0, x1, y1, cellW, cellH },
  };
}

/** Closed Path2D outline of piece (row, col) in image coordinates, shifted by -offset. */
export function buildPiecePath(edges: EdgeGrid, g: Geometry, row: number, col: number, offset: Pt = { x: 0, y: 0 }) {
  const { chains } = pieceEdges(edges, g, row, col);
  const path = new Path2D();
  path.moveTo(chains[0].from.x - offset.x, chains[0].from.y - offset.y);
  for (const chain of chains) appendSegments(path, chain.segs, offset);
  path.closePath();
  return path;
}

export interface CutOptions {
  /** Draw a thin dark outline on each piece (default true). Switch off before analysing pieces. */
  outline?: boolean;
  /** Random source for the knob directions (defaults to Math.random). */
  random?: () => number;
  /** Make canvases without the DOM, e.g. in Node tests. Defaults to document.createElement('canvas'). */
  createCanvas?: (width: number, height: number) => HTMLCanvasElement;
  /** Also return each piece's RGBA pixels (JigsawPiece.image). Default false. */
  captureImageData?: boolean;
  /** Produce PNG data URLs for the pieces and the preview (default true). */
  dataUrls?: boolean;
}

function domCanvas(width: number, height: number): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  return canvas;
}

/**
 * Cut an image into interlocking jigsaw pieces.
 * Each piece is exported on a canvas sized to its cell plus a TAB_MARGIN_RATIO
 * margin on every side, so protruding tabs fit, with a transparent background.
 * The source can be an image or a canvas of size w x h.
 */
export function cutIntoJigsawPieces(
  source: CanvasImageSource,
  w: number,
  h: number,
  rows: number,
  cols: number,
  options: CutOptions = {}
): JigsawSplitResult {
  const outline = options.outline ?? true;
  const makeCanvas = options.createCanvas ?? domCanvas;
  const wantUrls = options.dataUrls ?? true;
  const g: Geometry = { xs: gridLines(cols, w), ys: gridLines(rows, h) };
  const edges = generateEdges(rows, cols, options.random);

  const pieces: JigsawPiece[] = [];
  for (let row = 0; row < rows; row++) {
    for (let col = 0; col < cols; col++) {
      const { cell, types } = pieceEdges(edges, g, row, col);
      const marginX = cell.cellW * TAB_MARGIN_RATIO;
      const marginY = cell.cellH * TAB_MARGIN_RATIO;
      const cw = Math.max(1, Math.ceil(cell.cellW + 2 * marginX));
      const ch = Math.max(1, Math.ceil(cell.cellH + 2 * marginY));
      const canvas = makeCanvas(cw, ch);
      const ctx = canvas.getContext('2d');
      if (!ctx) throw new Error('Canvas is not supported in this browser.');
      ctx.clearRect(0, 0, cw, ch);

      // Offset so the cell's top-left corner sits at (marginX, marginY) on the piece canvas.
      const offset = { x: cell.x0 - marginX, y: cell.y0 - marginY };
      const path = buildPiecePath(edges, g, row, col, offset);

      ctx.save();
      ctx.clip(path);
      // Draw the full image shifted so image pixel (0,0) lands at -offset.
      ctx.drawImage(source, -offset.x, -offset.y, w, h);
      ctx.restore();

      if (outline) {
        ctx.save();
        ctx.strokeStyle = 'rgba(0, 0, 0, 0.45)';
        ctx.lineWidth = Math.max(1, Math.min(cell.cellW, cell.cellH) * 0.008);
        ctx.stroke(path);
        ctx.restore();
      }

      const piece: JigsawPiece = {
        row,
        col,
        dataUrl: wantUrls ? canvas.toDataURL('image/png') : '',
        width: cw,
        height: ch,
        edges: types,
      };
      if (options.captureImageData) {
        const data = ctx.getImageData(0, 0, cw, ch);
        piece.image = { width: cw, height: ch, data: new Uint8ClampedArray(data.data) };
      }
      pieces.push(piece);
    }
  }

  // Assembled preview: full image with every piece outline stroked on top.
  let previewDataUrl = '';
  if (wantUrls) {
    const preview = makeCanvas(w, h);
    const pctx = preview.getContext('2d');
    if (!pctx) throw new Error('Canvas is not supported in this browser.');
    pctx.drawImage(source, 0, 0, w, h);
    pctx.strokeStyle = 'rgba(255, 255, 255, 0.9)';
    pctx.lineWidth = Math.max(1.5, Math.min(w / cols, h / rows) * 0.012);
    pctx.shadowColor = 'rgba(0, 0, 0, 0.6)';
    pctx.shadowBlur = pctx.lineWidth * 1.5;
    for (let row = 0; row < rows; row++) {
      for (let col = 0; col < cols; col++) {
        pctx.stroke(buildPiecePath(edges, g, row, col));
      }
    }
    previewDataUrl = preview.toDataURL('image/png');
  }

  return { pieces, previewDataUrl, edges };
}

/** Browser convenience wrapper around cutIntoJigsawPieces for a loaded image element. */
export function splitIntoJigsawPieces(
  image: HTMLImageElement,
  rows: number,
  cols: number,
  options: CutOptions = {}
): JigsawSplitResult {
  const w = image.naturalWidth || image.width;
  const h = image.naturalHeight || image.height;
  return cutIntoJigsawPieces(image, w, h, rows, cols, options);
}
