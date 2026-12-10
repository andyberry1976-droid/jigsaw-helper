import { describe, expect, it } from 'vitest';
import { createImage, labDistance, rgbToLab, rotateImage, rotatePoint } from '../lib/pixels';

function marked(): ReturnType<typeof createImage> {
  // 3 wide, 2 tall; each pixel's red channel is its index + 1
  const img = createImage(3, 2);
  for (let i = 0; i < 6; i++) {
    img.data[i * 4] = i + 1;
    img.data[i * 4 + 3] = 255;
  }
  return img;
}

describe('rotateImage', () => {
  it('turns a 3x2 image clockwise into a 2x3 image', () => {
    const out = rotateImage(marked(), 1);
    expect([out.width, out.height]).toEqual([2, 3]);
    // original rows [1 2 3] / [4 5 6] become columns read bottom-to-top: [4 1] / [5 2] / [6 3]
    const reds = Array.from({ length: 6 }, (_, i) => out.data[i * 4]);
    expect(reds).toEqual([4, 1, 5, 2, 6, 3]);
  });

  it('four turns give the original back, and negative turns work', () => {
    const img = marked();
    expect(Array.from(rotateImage(img, 4).data)).toEqual(Array.from(img.data));
    expect(Array.from(rotateImage(rotateImage(img, 1), -1).data)).toEqual(Array.from(img.data));
    expect(Array.from(rotateImage(img, 3).data)).toEqual(Array.from(rotateImage(img, -1).data));
  });

  it('rotatePoint follows the pixels', () => {
    const img = marked();
    for (let turns = 0; turns < 4; turns++) {
      const out = rotateImage(img, turns);
      for (let y = 0; y < img.height; y++) {
        for (let x = 0; x < img.width; x++) {
          const p = rotatePoint({ x, y }, img.width, img.height, turns);
          expect(out.data[(p.y * out.width + p.x) * 4]).toBe(img.data[(y * img.width + x) * 4]);
        }
      }
    }
  });
});

describe('colour', () => {
  it('converts black, white and a mid grey to the expected Lab values', () => {
    const [lb] = rgbToLab(0, 0, 0);
    const [lw, aw, bw] = rgbToLab(255, 255, 255);
    expect(lb).toBeCloseTo(0, 1);
    expect(lw).toBeCloseTo(100, 0);
    expect(Math.abs(aw)).toBeLessThan(0.5);
    expect(Math.abs(bw)).toBeLessThan(0.5);
    expect(rgbToLab(119, 119, 119)[0]).toBeCloseTo(50, 0);
  });

  it('measures larger distances for more different colours', () => {
    const red = rgbToLab(200, 30, 30);
    const nearRed = rgbToLab(205, 35, 30);
    const blue = rgbToLab(30, 30, 200);
    expect(labDistance(red, 0, nearRed, 0)).toBeLessThan(labDistance(red, 0, blue, 0));
    expect(labDistance(red, 0, red, 0)).toBe(0);
  });
});
