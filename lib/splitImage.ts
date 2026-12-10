// Image-to-pieces splitter helpers (grid maths + client-side canvas extraction)

export interface GridSize {
  rows: number;
  cols: number;
  count: number;
}

export interface SplitPiece {
  row: number; // 0-based row index in the grid
  col: number; // 0-based column index in the grid
  dataUrl: string; // PNG data URL of the extracted piece
  width: number;
  height: number;
}

/**
 * Work out a rows x cols grid that approximates targetCount while respecting
 * the image aspect ratio and keeping pieces close to square.
 *
 * Starting estimate: cols = round(sqrt(n * w / h)), rows = round(n / cols).
 * We then try nearby candidate values for cols/rows and pick the grid whose
 * piece count is closest to n, breaking ties by how square the pieces are.
 */
export function computeGrid(targetCount: number, imageWidth: number, imageHeight: number): GridSize {
  const n = Math.max(1, Math.round(targetCount));
  const w = Math.max(1, imageWidth);
  const h = Math.max(1, imageHeight);
  const aspect = w / h;

  const estimateCols = Math.max(1, Math.round(Math.sqrt(n * aspect)));
  const candidates = new Map<string, GridSize>();

  const add = (rows: number, cols: number) => {
    rows = Math.max(1, Math.round(rows));
    cols = Math.max(1, Math.round(cols));
    candidates.set(rows + 'x' + cols, { rows, cols, count: rows * cols });
  };

  // Nearby candidates around the estimate (cols varied, rows derived from n)
  for (let c = estimateCols - 3; c <= estimateCols + 3; c++) {
    if (c < 1) continue;
    const exactRows = n / c;
    add(Math.round(exactRows), c);
    add(Math.floor(exactRows), c);
    add(Math.ceil(exactRows), c);
  }
  // Also vary rows and derive cols, to catch grids missed above
  const estimateRows = Math.max(1, Math.round(n / estimateCols));
  for (let r = estimateRows - 3; r <= estimateRows + 3; r++) {
    if (r < 1) continue;
    const exactCols = n / r;
    add(r, Math.round(exactCols));
    add(r, Math.floor(exactCols));
    add(r, Math.ceil(exactCols));
  }

  // How far a piece's shape is from square (0 = perfectly square)
  const squareness = (g: GridSize) => Math.abs(Math.log((aspect * g.rows) / g.cols));

  let best: GridSize | null = null;
  for (const g of Array.from(candidates.values())) {
    if (!best) {
      best = g;
      continue;
    }
    const diff = Math.abs(g.count - n) - Math.abs(best.count - n);
    if (diff < 0 || (diff === 0 && squareness(g) < squareness(best) - 1e-9)) {
      best = g;
    }
  }
  return best ?? { rows: 1, cols: 1, count: 1 };
}

/**
 * Boundary position for grid line i of parts along an axis of length size.
 * Proportional rounding spreads remainder pixels across the pieces and the last
 * boundary lands exactly on size, so the pieces cover the full image.
 */
function boundary(i: number, parts: number, size: number): number {
  return Math.round((i * size) / parts);
}

/**
 * Load an image from a URL (e.g. an object URL) in the browser.
 */
export function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('Could not load the image.'));
    img.src = src;
  });
}

/**
 * Cut an image into rows x cols plain rectangular pieces, each as a PNG data URL.
 *
 * TODO: v1 cuts plain rectangles only. Later, cut interlocking jigsaw shapes
 * (tabs / blanks) instead, describing each piece edge with EdgeType
 * ('flat' | 'tab' | 'blank') from lib/pieceAnalysis.ts so the matching engine
 * can score joins.
 */
export function splitImage(image: HTMLImageElement, rows: number, cols: number): SplitPiece[] {
  const w = image.naturalWidth || image.width;
  const h = image.naturalHeight || image.height;
  const canvas = document.createElement('canvas');
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas is not supported in this browser.');

  const pieces: SplitPiece[] = [];
  for (let row = 0; row < rows; row++) {
    const y0 = boundary(row, rows, h);
    const y1 = boundary(row + 1, rows, h);
    for (let col = 0; col < cols; col++) {
      const x0 = boundary(col, cols, w);
      const x1 = boundary(col + 1, cols, w);
      const pw = Math.max(1, x1 - x0);
      const ph = Math.max(1, y1 - y0);
      canvas.width = pw;
      canvas.height = ph;
      ctx.clearRect(0, 0, pw, ph);
      ctx.drawImage(image, x0, y0, pw, ph, 0, 0, pw, ph);
      pieces.push({ row, col, dataUrl: canvas.toDataURL('image/png'), width: pw, height: ph });
    }
  }
  return pieces;
}
