import assert from 'node:assert/strict';
import test from 'node:test';
import { registerBackground, restoreRegisteredBalloons } from '../public/svg-export/background-registration.mjs';

test('balloon export repairs only transparent donor pixels inside the registered original', async () => {
  const width = 7, height = 5;
  const source = new Uint8ClampedArray(width*height*4).fill(225);
  for (let p=3; p<source.length; p+=4) source[p]=255;
  const edited = new Uint8ClampedArray(source.length).fill(80);
  for (let p=3; p<edited.length; p+=4) edited[p]=255;
  const mask={x:2, y:2, w:3, h:1, covered:Uint8Array.of(1,1,1), text:new Uint8Array(3), body:new Uint8Array(3)};
  const offset=4*(2*width+3);
  edited.fill(0,offset,offset+4);
  const matrix={a:1,b:0,c:0,d:1,e:0,f:0};
  let repaired=false, closed=false;
  const open=async()=>({
    async repair(pixels, stride, m, region) {
      assert.equal(stride,width); assert.equal(m,mask);
      assert.deepEqual([...region.target],[0,1,0]);
      pixels.set([88,91,95],offset); repaired=true;
    },
    async close(){closed=true;}
  });
  const result=await restoreRegisteredBalloons(source,edited,width,[mask],matrix,undefined,open);
  assert.ok(repaired&&closed);
  assert.deepEqual(result.transparentRepairs,[{balloon:1,pixels:1}]);
  assert.deepEqual([...result.restored.slice(offset-4,offset+8)],[80,80,80,255,88,91,95,255,80,80,80,255]);
  assert.deepEqual(result.restored.slice(0,offset-4),source.slice(0,offset-4));
  await assert.rejects(restoreRegisteredBalloons(source,edited,width,[mask],{...matrix,e:width},undefined,open),/原稿の端まで届いていません/);
  await assert.rejects(restoreRegisteredBalloons(source,edited,width,[mask],matrix,undefined,async()=>{throw Error('補完失敗');}),/補完失敗/);
});

const width = 240, height = 336;
function page() {
  const pixels = new Uint8ClampedArray(width * height * 4);
  let seed = 32;
  for (let p = 0; p < width * height; p++) {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    const value = 32 + ((seed >> 16) & 127);
    pixels.set([value, value, value, 255], 4 * p);
  }
  return pixels;
}

function editedPage(original, sourceAt) {
  const edited = new Uint8ClampedArray(original.length);
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    const [sx, sy] = sourceAt(x, y);
    if (sx < 0 || sy < 0 || sx >= width || sy >= height) continue;
    const value = original[4 * (sy * width + sx)] + 12;
    edited.set([value, value, value, 255], 4 * (y * width + x));
  }
  return edited;
}

function edgeMask() {
  const mask = new Uint8Array(width * height);
  for (let y = 249; y < 285; y++) mask.fill(1, y * width + width - 27, (y + 1) * width);
  return mask;
}

test('stationary edges cover a border balloon when interior patches move independently', () => {
  const source = page();
  const edit = editedPage(source, (x, y) => {
    const localMove = (Math.floor(x / 32) + Math.floor(y / 45)) % 5 === 0 &&
      x > 18 && y > 18 && x < width - 18 && y < height - 18;
    return [localMove ? x - 2 : x, y];
  });
  const edge = registerBackground(source, edit, edgeMask(), width, height);
  assert.deepEqual(edge.matrix, [1, 0, 0, 1, 0, 0], 'stationary texture at all four borders supports the unshifted donor');
  const coveredAtFullSize = registerBackground(source, edit, edgeMask(), width, height, () => false);
  assert.equal(coveredAtFullSize.method, 'affine', 'preserve the original fit when full-size pixels cover the request');
  const interior = new Uint8Array(width * height);
  for (let y = 249; y < 285; y++) interior.fill(1, y * width + 125, y * width + 150);
  assert.equal(registerBackground(source, edit, interior, width, height).method, 'affine');
});

test('an actual translation that loses the requested edge is not snapped to the page', () => {
  const source = page(), edit = editedPage(source, (x, y) => [x - 6, y - 4]);
  const { matrix } = registerBackground(source, edit, edgeMask(), width, height);
  const [a, b, c, d, e, f] = matrix;
  assert.ok(Math.abs(a * 120 + c * 154 + e - 126) < .5);
  assert.ok(Math.abs(b * 120 + d * 154 + f - 158) < .5);
  assert.ok(a * (width - .5) + c * 266 + e > width, 'the lost right edge remains outside the donor');
});

test('page-wide scale remains measurable with a balloon near the right edge', () => {
  const source = page();
  const edit = editedPage(source, (x, y) => [Math.round((x - 120) / 1.03 + 120), Math.round((y - 168) / .98 + 168)]);
  const { matrix } = registerBackground(source, edit, edgeMask(), width, height);
  assert.ok(Math.abs(matrix[0] - 1.03) < .008, 'retain the measured horizontal scale');
  assert.ok(Math.abs(matrix[3] - .98) < .008, 'retain the measured vertical scale');
});

test('a subpixel expansion that moves the outermost features must preserve the measured affine model', () => {
  const source = page();
  const edit = editedPage(source, (x, y) => [Math.round((x - 120) / 1.006 + 120), y]);
  const registration = registerBackground(source, edit, edgeMask(), width, height);
  assert.equal(registration.method, 'affine', 'interior majority must not override motion at the actual edge');
  assert.ok(registration.matrix[0] > 1);
});

test('edit area near a page edge gets working room while interior art keeps its native geometry', async () => {
  const { balloonEditFrame, composeBalloonEditTransform } = await import('../public/svg-export/background-registration.mjs');
  const pageWidth = 2240, pageHeight = 3168;
  const inner = [{x: 1013, y: 1456, w: 464, h: 579}];
  const nearRight = [{x: 1849, y: 1505, w: 332, h: 461}];
  assert.equal(balloonEditFrame(inner, pageWidth, pageHeight), null);
  const frame = balloonEditFrame(nearRight, pageWidth, pageHeight);
  assert.ok(frame && frame.x > 0 && frame.y > 0);
  const fittedEdit = [1.07, 0, 0, 1, -78.4, 0];
  const rightmost = 2180.5;
  assert.ok(fittedEdit[0] * rightmost + fittedEdit[4] > pageWidth);
  const mapped = composeBalloonEditTransform(fittedEdit, frame, pageWidth, pageHeight);
  assert.ok(mapped[0] * rightmost + mapped[4] < pageWidth);
  assert.deepEqual(composeBalloonEditTransform(fittedEdit, null, pageWidth, pageHeight), fittedEdit);
});
