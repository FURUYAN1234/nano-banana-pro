import test from 'node:test';
import assert from 'node:assert/strict';
import { findBalloons } from '../public/svg-export/manga-regions.mjs';

test('balloon detection preserves dark and colored lettering but ignores colored crumbs on a white plate', () => {
  const width = 720, height = 420;
  const image = new Uint8ClampedArray(width * height * 4);
  function paintRect(x, y, w, h, color) {
    for (let row = y; row < y + h; row++) {
      for (let col = x; col < x + w; col++) image.set(color, 4 * (row * width + col));
    }
  }
  const white = [255, 255, 255, 255];
  const black = [26, 25, 24, 255];
  const red = [168, 28, 66, 255];
  const redEdge = [231, 138, 161, 255];
  const crumb = [169, 104, 29, 255];
  const topping = [223, 153, 83, 255];
  paintRect(0, 0, width, height, [126, 89, 68, 255]);
  for (const x of [25, 255, 485]) paintRect(x, 80, 190, 158, white);

  for (const [x, color, edge] of [[25, black, [162, 161, 161, 255]], [255, red, redEdge]]) {
    for (const dx of [52, 107]) {
      for (const y of [114, 143, 174]) {
        paintRect(x + dx - 2, y - 2, 22, 19, edge);
        paintRect(x + dx, y, 18, 15, color);
      }
    }
  }
  for (const dx of [30, 63, 98, 135]) {
    for (const y of [104, 133, 164, 193]) {
      paintRect(485 + dx - 7, y, 26, 12, topping);
      paintRect(485 + dx + 1, y + 1, 11, 8, crumb);
    }
  }
  paintRect(542, 151, 6, 4, black);

  const matches = findBalloons(image, width, height);
  assert.deepEqual(matches.map(({ rect }) => rect.x), [25, 255]);
});
