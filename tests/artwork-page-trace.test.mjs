import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createRequire} from 'node:module';
import test from 'node:test';
import {initWasm, Resvg} from '@resvg/resvg-wasm';
import {initSync, to_svg} from 'vtracer-wasm';
import {traceArtworkColors} from '../public/svg-export/artwork-colors.mjs';
import {editableInk} from '../public/svg-export/artwork-vectors.mjs';

const require = createRequire(import.meta.url);
await initWasm(readFileSync(require.resolve('@resvg/resvg-wasm/index_bg.wasm')));
initSync({module: readFileSync(require.resolve('vtracer-wasm/vtracer.wasm'))});

function render(width, height, content) {
  const svg = '<svg xmlns="http://www.w3.org/2000/svg" xmlns:inkscape="http://www.inkscape.org/namespaces/inkscape" ' +
    'width="' + width + '" height="' + height + '">' + content + '</svg>';
  const tree = new Resvg(svg), image = tree.render();
  try {
    return new Uint8Array(image.pixels);
  } finally {
    image.free();
    tree.free();
  }
}

test('a solid thin frame over changing local contrast remains continuous after separating its ink', () => {
  const width = 220, height = 148, tone = [32, 45, 57, 255];
  const rgba = new Uint8ClampedArray(width * height * 4);
  const frame = [];
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    const p = y * width + x;
    const depth = Math.min(x, y, width - 1 - x, height - 1 - y);
    const interior = (x % 31 < 2 || y % 23 < 2) ? [139, 158, 166, 255] : [37, 60, 79, 255];
    const color = depth < 10 ? [248, 247, 236, 255] : depth < 17 ? tone : interior;
    rgba.set(color, 4 * p);
    if (depth >= 10 && depth < 17) frame.push(p);
  }
  const ink = editableInk(rgba, width, height);
  const over = render(width, height, ink.strokes + ink.outlines);
  const gaps = frame.filter(p => tone.slice(0, 3).some((c, k) => {
    const premultiplied = over[4 * p + k];
    return Math.abs(c - (premultiplied + ink.paint[4 * p + k] * (1 - over[4 * p + 3] / 255))) > 18;
  }));
  assert.ok(gaps.length / frame.length < .005, gaps.length + ' interrupted frame pixels');
});

test('the space between two pale marks in a shaded fill stays in the paint layer', () => {
  const width = 130, height = 50, rgba = new Uint8ClampedArray(width * height * 4), between = [];
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    const p = y * width + x;
    const stripe = x > 15 && x < 110 && (y === 19 || y === 27);
    const light = Math.round(x / 17);
    const color = stripe ? [147, 162, 173, 255] : [30 + light, 54 + light, 69 + light, 255];
    rgba.set(color, 4 * p);
    if (x > 30 && x < 95 && y > 19 && y < 27) between.push(p);
  }
  const ink = editableInk(rgba, width, height);
  assert.ok(between.every(p => !ink.mask[p]), 'unmarked water was removed from the paint');
});

function checkWash(width, height, axes) {
  const input = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    const t = .24 * x / width + .76 * y / height;
    input.set([39 + 151 * t, 56 + 92 * t, 74 + 74 * t, 255], (y * width + x) * 4);
  }
  const paths = traceArtworkColors(input, width, height, () => {}, to_svg);
  assert.doesNotMatch(paths, /<image\b/);
  const output = render(width, height, paths);
  let samples = 0, error = 0, maxJump = 0;
  for (let y = 9; y < height - 9; y += 7) for (let x = 9; x < width - 9; x += 7) {
    const at = (y * width + x) * 4;
    assert.equal(output[at + 3], 255);
    for (let k = 0; k < 3; k++) error += Math.abs(output[at + k] - input[at + k]);
    samples += 3;
  }
  // Check every row/column for a long colour discontinuity, including new
  // partition sizes. An ordinary colour step on the sloped wash is short.
  for (const vertical of axes) {
    const length = vertical ? height : width, breadth = vertical ? width : height;
    for (let axis = 1; axis < length; axis++) {
      let sum = 0, count = 0;
      for (let cross = 3; cross < breadth - 3; cross += 3) {
        const at = (vertical ? axis * width + cross : cross * width + axis) * 4;
        for (let k = 0; k < 3; k++) sum += Math.abs(output[at + k] - output[at - (vertical ? width : 1) * 4 + k]);
        count += 3;
      }
      maxJump = Math.max(maxJump, sum / count);
    }
  }
  assert.ok(error / samples < 2, 'mean channel error ' + error / samples);
  assert.ok(maxJump < 3, 'long colour discontinuity ' + maxJump);
}

test('continuous colour crosses the page in landscape and portrait vector exports', () => {
  checkWash(954, 143, [false]);
  checkWash(157, 912, [true]);
});

test('a large opaque wash keeps both joins opaque and continuous when the working set is partitioned', () => {
  checkWash(1536, 1048, [false, true]);
});
