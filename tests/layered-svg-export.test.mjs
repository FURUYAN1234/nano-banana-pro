import assert from 'node:assert/strict';
import test from 'node:test';
import { registerBackground } from '../public/svg-export/background-registration.mjs';
import { artworkOpacity } from '../public/svg-export/artwork-opacity.mjs';
import { editableInk } from '../public/svg-export/artwork-vectors.mjs';
import { hasEnclosedFace } from '../public/svg-export/background-faces.mjs';
import { correctionArea } from '../public/svg-export/local-background-repair.mjs';
import { maskOutline, pressureStroke, splitInk } from '../public/svg-export/vector-geometry.mjs';
import { matchWords } from '../public/svg-export/svg-dialogue.mjs';
import { balloonRemovalInstruction } from '../src/lib/svg-background-edit.js';

test('transparent colored washes preserve alpha as editable SVG geometry', () => {
  const rgba = new Uint8ClampedArray(6 * 8 * 4);
  const setColumn = (x, a) => {
    for (let y = 0; y < 8; y++) rgba[(y * 6 + x) * 4 + 3] = a;
  };
  assert.deepEqual(artworkOpacity(rgba, 6, 8), {defs: '', attribute: ''});
  setColumn(2, 255);
  assert.equal(artworkOpacity(rgba, 6, 8).attribute, '');
  setColumn(2, 128);
  assert.equal(artworkOpacity(rgba, 6, 8).attribute, ` opacity="${128 / 255}"`);
  setColumn(3, 128);
  setColumn(4, 255);
  const result = artworkOpacity(rgba, 6, 8);
  assert.match(result.attribute, /mask="url\(#art-opacity\)"/);
  assert.match(result.defs, /M2 0h2v8h-2Z/);
  assert.match(result.defs, /M4 0h1v8h-1Z/);
  assert.equal((result.defs.match(/<path/g) || []).length, 2);
});

test('the edit uses measured pixels and an explicit mask convention for the selected provider', () => {
  const page = {width:2240,height:3168,regions:[{x:411,y:212,w:339,h:401},{x:1552,y:214,w:339,h:364}]};
  const prompt = balloonRemovalInstruction(page,true);
  assert.match(prompt,/2240 px、高さ 3168 px/);
  assert.match(prompt,/フキダシは2個/);
  assert.match(prompt,/新たに描く顔・頭・人物は0人/);
  assert.match(prompt,/2\. x=1552, y=214, width=339, height=364 px/);
  assert.match(prompt,/透明部/);
  assert.match(balloonRemovalInstruction(page,false),/白が編集範囲、黒が保持範囲/);
});

test('a taper drawn on a transparent background retains an editable width', () => {
  const width = 140, height = 55;
  const pixels = new Uint8ClampedArray(width * height * 4);
  for (let x = 10; x < 129; x++) {
    const radius = 1 + Math.round(4 * Math.sin(Math.PI * (x - 10) / 119));
    for (let y = 27 - radius; y <= 27 + radius; y++) {
      pixels.set([24, 35, 52, 255], 4 * (y * width + x));
    }
  }
  const ink = editableInk(pixels, width, height);
  assert.equal(ink.strokeCount, 1);
  assert.match(ink.strokes, /fill="#182334"/);
  assert.match(ink.definitions, /effect="powerstroke"/);
});

test('the face check requires a full detection window inside the paint mask', () => {
  const size = 64, mask = new Uint8Array(size * size), gray = new Uint8Array(size * size);
  // This deliberately permissive model accepts every scan window. It isolates
  // the ownership check from recognition accuracy on any particular drawing.
  const permissive = {features: [], stages: [{threshold: 0, classifiers: []}]};
  assert.equal(hasEnclosedFace(gray, mask.fill(1), size, size, permissive), true);
  for (let i = 0; i < mask.length; i++) mask[i] = (i % size) < 18 ? 1 : 0;
  assert.equal(hasEnclosedFace(gray, mask, size, size, permissive), false);
});

test('local repair writes only rejected paint and keeps edge crops inside non-square pages', () => {
  const w = 34, h = 50;
  const mask = {x: 2, y: 0, w, h, covered: new Uint8Array(w*h).fill(1)};
  for (let y = 0; y < h; y++) mask.covered[y*w+7] = 0;
  const area = correctionArea(mask, {cx: 12, cy: 8, size: 12}, 40, 100);
  assert.equal(area.x, 0);
  assert.equal(area.y, 0);
  assert.ok(area.w <= 40 && area.h <= 100);
  assert.equal(area.target[11*w+12], 1);
  assert.equal(area.target[11*w+7], 0);
  assert.equal(area.target[45*w+12], 0);
  for (let i = 0; i < area.target.length; i++) if (area.target[i]) {
    const x = mask.x + i%w, y = mask.y + Math.floor(i/w);
    assert.ok(mask.covered[i] && x >= area.x && x < area.x+area.w && y >= area.y && y < area.y+area.h);
  }
});

function art(w,h,seed) {
  const rgb=new Uint8ClampedArray(w*h*4);
  for(let y=0;y<h;y++)for(let x=0;x<w;x++){
    seed=(Math.imul(seed,1664525)+1013904223)>>>0;
    const z=seed>>>24;
    rgb.set([z,z,z,255],4*(y*w+x));
  }
  return rgb;
}
test('registration keeps matched pixels and recovers a shifted page outside the edit', () => {
  const w=167,h=184,original=art(w,h,7),blocked=new Uint8Array(w*h);
  assert.equal(registerBackground(original,original,blocked,w,h).method,'same-pixels');
  const moved = new Uint8ClampedArray(original.length);
  for(let y=4;y<h;y++)for(let x=6;x<w;x++)
    moved.set(original.subarray(4*((y-4)*w+x-6),4*((y-4)*w+x-6)+4),4*(y*w+x));
  for(let y=20;y<65;y++)for(let x=45;x<105;x++)blocked[y*w+x]=1;
  const result=registerBackground(original,moved,blocked,w,h);
  assert.equal(result.method,'affine');
  assert.ok(Math.abs(result.matrix[4]-6)<.4 && Math.abs(result.matrix[5]-4)<.4);
  assert.throws(()=>registerBackground(original,art(w,h,48),blocked,w,h),/位置/);
});

test('an isolated taper can be edited, intersecting branches retain a filled outline',()=>{
  const w=76,h=40,mask=new Uint8Array(w*h),cross=new Uint8Array(w*h);
  for(let x=6;x<69;x++)for(let y=0;y<h;y++){
    if(Math.abs(y-20)<=1+Math.floor((31-Math.abs(x-37))/7))mask[y*w+x]=1;
    if(Math.abs(y-20)<=1 || Math.abs(x-38)<=1)cross[y*w+x]=1;
  }
  assert.ok(pressureStroke(mask,w,h)?.samples.length>2);
  assert.equal(pressureStroke(cross,w,h),null);
  assert.ok(maskOutline(cross,w,h).length>0);
});

test('a solid shadow remains paint and an unrelated script cannot replace printed letters',()=>{
  const w=80,h=40,rgb=new Uint8ClampedArray(w*h*4);
  for(let y=0;y<h;y++)for(let x=0;x<w;x++){
    const l=(x<39&&y>5&&y<35)||(x>49&&x<77&&y===19)?22:235;
    rgb.set([l,l,l,255],4*(y*w+x));
  }
  const ink=splitInk(rgb,w,h);
  assert.equal(ink.mask[20*w+21],0);
  assert.equal(ink.mask[19*w+61],1);
  assert.equal(matchWords([['すみません。']],[{text:'大きな時計です。'}]).size,0);
  assert.equal(matchWords([['すみません。']],[{text:'すみません。'}]).get(0).text,'すみません。');
});
