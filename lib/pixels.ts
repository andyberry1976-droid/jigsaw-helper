// Plain pixel helpers. Everything in the analysis pipeline works on RGBA byte
// arrays (not on canvases), so it runs the same in the browser and in Node tests.

export interface Pt {
  x: number;
  y: number;
}

/** RGBA image, row-major, 4 bytes per pixel (same layout as ImageData). */
export interface PlainImage {
  width: number;
  height: number;
  data: Uint8ClampedArray;
}

export function createImage(width: number, height: number): PlainImage {
  return { width, height, data: new Uint8ClampedArray(width * height * 4) };
}

/** Rotate by one quarter turn clockwise: old (x, y) lands on (height - 1 - y, x). */
function rotateOnce(img: PlainImage): PlainImage {
  const { width: w, height: h } = img;
  const out = createImage(h, w);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const src = (y * w + x) * 4;
      const dst = (x * h + (h - 1 - y)) * 4;
      out.data[dst] = img.data[src];
      out.data[dst + 1] = img.data[src + 1];
      out.data[dst + 2] = img.data[src + 2];
      out.data[dst + 3] = img.data[src + 3];
    }
  }
  return out;
}

/** Rotate an image by a number of quarter turns clockwise (any integer). */
export function rotateImage(img: PlainImage, quarterTurns: number): PlainImage {
  const turns = ((quarterTurns % 4) + 4) % 4;
  let out = img;
  for (let i = 0; i < turns; i++) out = rotateOnce(out);
  return turns === 0 ? { width: img.width, height: img.height, data: img.data.slice() } : out;
}

/** Where a point of a width x height image ends up after rotating by quarter turns clockwise. */
export function rotatePoint(p: Pt, width: number, height: number, quarterTurns: number): Pt {
  const turns = ((quarterTurns % 4) + 4) % 4;
  let { x, y } = p;
  let w = width;
  let h = height;
  for (let i = 0; i < turns; i++) {
    const nx = h - 1 - y;
    const ny = x;
    x = nx;
    y = ny;
    [w, h] = [h, w];
  }
  return { x, y };
}

// --- Colour -----------------------------------------------------------------

function srgbToLinear(v: number): number {
  const c = v / 255;
  return c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
}

function labF(t: number): number {
  return t > 216 / 24389 ? Math.cbrt(t) : (24389 / 27 * t + 16) / 116;
}

/** sRGB (0..255) to CIE L*a*b* (D65). */
export function rgbToLab(r: number, g: number, b: number): [number, number, number] {
  const lr = srgbToLinear(r);
  const lg = srgbToLinear(g);
  const lb = srgbToLinear(b);
  const x = (0.4124564 * lr + 0.3575761 * lg + 0.1804375 * lb) / 0.95047;
  const y = 0.2126729 * lr + 0.7151522 * lg + 0.072175 * lb;
  const z = (0.0193339 * lr + 0.119192 * lg + 0.9503041 * lb) / 1.08883;
  const fx = labF(x);
  const fy = labF(y);
  const fz = labF(z);
  return [116 * fy - 16, 500 * (fx - fy), 200 * (fy - fz)];
}

/** Euclidean distance in Lab space (CIE76 delta E). */
export function labDistance(a: ArrayLike<number>, ai: number, b: ArrayLike<number>, bi: number): number {
  const dl = a[ai] - b[bi];
  const da = a[ai + 1] - b[bi + 1];
  const db = a[ai + 2] - b[bi + 2];
  return Math.sqrt(dl * dl + da * da + db * db);
}
