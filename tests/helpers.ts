// Test helpers: a deterministic synthetic picture and a Node canvas to cut it with
// the real splitter (no browser needed).

import { createCanvas, Path2D } from '@napi-rs/canvas';
import { cutIntoJigsawPieces, type JigsawPiece } from '../lib/jigsawShapes';
import { createImage, type PlainImage } from '../lib/pixels';
import { scramblePuzzle, type ScrambledPuzzle } from '../lib/puzzle';
import { seededRandom } from '../lib/random';

// The splitter builds Path2D outlines; Node has none of its own.
(globalThis as unknown as { Path2D: unknown }).Path2D = Path2D;

/**
 * A landscape-like picture built from smooth gradients, hills, stripes, blocks and
 * a little noise, so that neighbouring areas differ the way a real photo does.
 */
export function syntheticPicture(width: number, height: number, seed = 7): PlainImage {
  const img = createImage(width, height);
  const rnd = seededRandom(seed);
  const hash = (x: number, y: number) => {
    let h = (x * 374761393 + y * 668265263 + seed * 1442695041) | 0;
    h = Math.imul(h ^ (h >>> 13), 1274126177);
    return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
  };
  const blocks = Array.from({ length: 14 }, () => ({
    x: rnd() * width,
    y: height * (0.45 + rnd() * 0.5),
    w: width * (0.04 + rnd() * 0.1),
    h: height * (0.05 + rnd() * 0.15),
    c: [rnd() * 255, rnd() * 255, rnd() * 255],
  }));
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const fx = x / width;
      const fy = y / height;
      let r = 40 + 190 * fy;
      let g = 90 + 120 * (1 - fy) * (0.5 + 0.5 * Math.sin(fx * 9));
      let b = 220 - 150 * fy;
      const hill = 0.55 + 0.12 * Math.sin(fx * 11) + 0.07 * Math.sin(fx * 29 + 1);
      if (fy > hill) {
        const stripe = Math.floor(fx * 24 + fy * 8) % 2 === 0;
        r = stripe ? 60 : 100;
        g = (stripe ? 150 : 120) + 60 * Math.sin(fy * 20);
        b = 50;
      }
      const sun = Math.hypot(fx - 0.75, fy - 0.2);
      if (sun < 0.09) [r, g, b] = [250, 220, 90];
      for (const k of blocks) {
        if (x >= k.x && x < k.x + k.w && y >= k.y && y < k.y + k.h) [r, g, b] = k.c;
      }
      const noise = (hash(x, y) - 0.5) * 14;
      const i = (y * width + x) * 4;
      img.data[i] = r + noise;
      img.data[i + 1] = g + noise;
      img.data[i + 2] = b + noise;
      img.data[i + 3] = 255;
    }
  }
  return img;
}

/** Cut a picture with the real splitter, in Node. Pieces carry RGBA pixels, no outline stroke. */
export function cutPicture(
  picture: PlainImage,
  rows: number,
  cols: number,
  seed = 1
): JigsawPiece[] {
  const src = createCanvas(picture.width, picture.height);
  const ctx = src.getContext('2d');
  const data = ctx.createImageData(picture.width, picture.height);
  data.data.set(picture.data);
  ctx.putImageData(data, 0, 0);
  const result = cutIntoJigsawPieces(src as unknown as CanvasImageSource, picture.width, picture.height, rows, cols, {
    outline: false,
    random: seededRandom(seed),
    createCanvas: (w, h) => createCanvas(w, h) as unknown as HTMLCanvasElement,
    captureImageData: true,
    dataUrls: false,
  });
  return result.pieces;
}

export function buildPuzzle(opts: {
  rows: number;
  cols: number;
  cell?: number;
  pictureSeed?: number;
  shapeSeed?: number;
  shuffleSeed?: number;
  rotate?: boolean;
}): ScrambledPuzzle & { cut: JigsawPiece[] } {
  const { rows, cols, cell = 64, pictureSeed = 7, shapeSeed = 1, shuffleSeed = 99, rotate = false } = opts;
  const picture = syntheticPicture(cols * cell, rows * cell, pictureSeed);
  const cut = cutPicture(picture, rows, cols, shapeSeed);
  return { ...scramblePuzzle(cut, rows, cols, seededRandom(shuffleSeed), rotate), cut };
}
