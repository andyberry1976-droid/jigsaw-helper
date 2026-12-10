// Image-to-pieces splitter helpers: grid maths + image loading.
// Piece shapes and canvas extraction live in lib/jigsawShapes.ts.

export interface GridSize {
  rows: number;
  cols: number;
  count: number;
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
