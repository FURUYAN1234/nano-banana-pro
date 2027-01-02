import assert from 'node:assert/strict';
import test from 'node:test';
import {decode, encode} from 'fast-png';
import {readPsd, initializeCanvas} from 'ag-psd';
import {photoshopShape} from '../src/lib/manga-psd-path.js';
import {buildPanelSvg, buildClipPayload, buildMangaPsd} from '../src/lib/manga-psd.js';

initializeCanvas(() => { throw Error('Unexpected canvas'); },
  (width, height) => ({width, height, data: new Uint8ClampedArray(width * height * 4)}));

import {addPreciseInk} from '../src/lib/precise-ink.js';

const width = 24, height = 20;
const raster = new Uint8Array(width * height * 4).fill(254);
raster.set([164, 81, 22, 17], 0);
const png = Buffer.from(encode({width, height, channels: 4, data: raster})).toString('base64');
const letter = '<path d="M2 1h2v5H2z" fill="#101010"/>';
const body = '<path d="M1 1h14v12H1z M5 4v3h3V4z" fill="white"/>';
const live = '<text font-size="6" writing-mode="tb"><tspan x="4" y="1">甲</tspan><tspan x="1" y="1">乙</tspan></text>';
function input(withBubble, withLive, mask = false, dialogues = [live]) {
  const b = dialogues.map((dialogue, i) => {
    const id = 'balloon-' + (i+1);
    return '<g id="' + id + '"><g transform="translate(2 3)"><g id="' + id + '-body">' + body + '</g>' +
      '<g id="' + id + '-lettering">' + letter + (withLive ? dialogue : '') + '</g></g></g>';
  }).join('');
  return '<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="24" height="20">' +
    '<defs/><g id="art-raster"><image xlink:href="data:image/png;base64,' + png + '"/></g>' +
    '<g id="art-vector" style="display:none"' + (mask ? ' mask="url(#art-opacity)"' : '') + '><g id="art-colors">' + body + '</g><g id="art-ink">' + letter + '</g></g>' +
    '<g id="balloons">' + (withBubble ? b : '') + '</g></svg>';
}
function transparentPreview(svg) {
  const [, width, height] = svg.match(/width="(\d+)" height="(\d+)"/).map(Number);
  return {width, height, data: new Uint8ClampedArray(width * height * 4)};
}
async function reopen(withBubble, withLive, mask = false) {
  const result = buildMangaPsd(input(withBubble, withLive, mask), transparentPreview);
  return {result, document: readPsd(await result.file.arrayBuffer(), {useImageData: true})};
}

test('precise outlines round-trip through SVG and editable PSD with the original composite intact',async()=>{
  const source=new Blob([input(true,true)],{type:'image/svg+xml'});
  const stroke={d:'M2 1L6 1A1 1 0 0 0 6 3L2 3Z',center:'M2 2L6 2',widths:[1.5,2],opacity:.75};
  const data={width,height,paths:[stroke]};
  const output=await (await addPreciseInk(source,data)).text();
  assert.match(output,/id="precise-ink"[^>]*style="display:none"/);
  const result=buildMangaPsd(output,transparentPreview);
  const psd=readPsd(await result.file.arrayBuffer(),{useImageData:true});
  const extra=psd.children[1].children.at(-1);
  assert.equal(psd.linkedFiles.length,3);
  assert.ok(extra.hidden);
  assert.equal(extra.placedLayer.type,'vector');
  const embedded=psd.linkedFiles.find(f=>f.id===extra.placedLayer.id);
  assert.equal(embedded.name,'precise-ink.svg');
  const svg=new TextDecoder().decode(embedded.data);
  assert.match(svg,/data-ink-widths="1.5 2"/);
  assert.match(svg,/data-ink-center="M2 2L6 2"/);
  assert.ok(svg.includes(stroke.d));
  assert.doesNotMatch(svg,/display:none|base64/);
  assert.deepEqual(psd.imageData.data,(await reopen(true,true)).document.imageData.data);
  assert.equal(await addPreciseInk(source,{...data,paths:[]}),source);
  await assert.rejects(addPreciseInk(source,{...data,width:2}));
  await assert.rejects(addPreciseInk(source,{...data,paths:[{...stroke,d:'"/><script/>'}]}));
});

test('PSD knots preserve translated quadratic tangents, closing controls and counters', () => {
  const {paths} = photoshopShape('M0 0Q6 0 6 6Q6 9 0 0ZM1 1h2v2h-2z', 'translate(2 3)');
  assert.equal(paths.length, 2);
  assert.deepEqual(paths[0].knots.map(k => k.points), [[6,9,2,3,6,3],[8,5,8,9,8,11]]);
  assert.equal(paths[0].operation, 'combine');
  assert.equal(paths[1].operation, undefined);
});

test('PSD stores straight-alpha art, two embedded vector sources and correctly oriented native dialogue', async () => {
  const {document, result} = await reopen(true, true, true);
  const [image, vector, bubbles] = document.children;
  assert.deepEqual(image.imageData.data.slice(0, 4), new Uint8ClampedArray([164, 81, 22, 17]));
  assert.deepEqual(document.children.map(layer => !!layer.hidden), [false, true, false]);
  assert.equal(vector.mask.imageData.data[0], 17);
  assert.deepEqual(vector.children.map(layer => [layer.name, layer.placedLayer.type]), [['塗り','vector'], ['線','vector']]);
  for (const [i, embedded] of document.linkedFiles.entries()) {
    assert.equal(embedded.id, vector.children[i].placedLayer.id);
    const source = new TextDecoder().decode(embedded.data);
    assert.match(source, /<path /); assert.doesNotMatch(source, /<image|base64,|id="balloons"/);
  }
  const [shape, glyphs, text] = bubbles.children[0].children;
  assert.equal(shape.children[0].vectorMask.paths.length, 2);
  assert.equal(glyphs.children[0].vectorFill.type, 'color');
  assert.ok(text.hidden);
  assert.equal(text.text.orientation, 'vertical');
  assert.equal(text.text.text.replace(/\r/g, '\n'), '甲\n乙');
  assert.equal(result.editableTextCount, 1);
});

test('unmatched lettering stays editable as printed shapes; pages without balloons keep a togglable empty group', async () => {
  const unmatched = await reopen(true, false);
  assert.equal(unmatched.result.balloonCount, 1);
  assert.equal(unmatched.result.editableTextCount, 0);
  const children = unmatched.document.children[2].children[0].children;
  assert.equal(children.length, 2);
  assert.ok(children[1].children[0].vectorMask);
  const noDialogue = await reopen(false, false);
  assert.deepEqual(noDialogue.document.children[2].children, []);
  assert.equal(noDialogue.result.balloonCount, 0);
});

test('matched Japanese dialogues have unique Photoshop story indices across intervening unmatched balloons', async () => {
  const horizontal = '<text font-size="6"><tspan x="1" y="6">海へ！</tspan></text>';
  const result = buildMangaPsd(input(true, true, false, [live, '', horizontal]), transparentPreview);
  const doc = readPsd(await result.file.arrayBuffer(), {useImageData: true});
  const balloons = doc.children[2].children;
  const layers = balloons.flatMap(bubble => bubble.children.filter(layer => layer.text));
  assert.deepEqual(layers.map(layer => layer.text.index), [0, 1]);
  assert.deepEqual(layers.map(layer => [layer.text.text, layer.text.orientation, layer.hidden]),
    [['甲\n乙', 'vertical', true], ['海へ！', 'horizontal', true]]);
  assert.equal(result.editableTextCount, 2);
  assert.equal(balloons[1].children.some(layer => layer.text), false);
});

test('CLIP stores the balloon shape and lettering as two ordered, independent layers', async () => {
  const preview = svg => {
    const image = transparentPreview(svg);
    const shade = svg.includes('fill="#101010"') ? 16 : 255;
    for (let pixel = 0; pixel < image.data.length; pixel += 4) {
      image.data.set([shade, shade, shade, 255], pixel);
    }
    return image;
  };
  const bytes = Buffer.from(await buildClipPayload(input(true, true), preview).arrayBuffer());
  const end = 4 + bytes.readUInt32LE(0);
  const {records} = JSON.parse(bytes.subarray(4, end).toString('utf8'));
  assert.equal(records.length, 3);
  assert.match(records[0].name, /フキダシなし/);
  assert.match(records[1].name, /｜セリフ$/);
  assert.match(records[2].name, /｜形$/);
  assert.equal(records[1].name.split('｜')[0], records[2].name.split('｜')[0]);
  const startOfLettering = end + records[0].bytes;
  const startOfShape = startOfLettering + records[1].bytes;
  const lettering = decode(bytes.subarray(startOfLettering, startOfShape));
  const shape = decode(bytes.subarray(startOfShape, startOfShape + records[2].bytes));
  assert.deepEqual([...lettering.data.subarray(0, 4)], [16, 16, 16, 255]);
  assert.deepEqual([...shape.data.subarray(0, 4)], [255, 255, 255, 255]);
  assert.ok(lettering.width < shape.width);
});

test('CLIP keeps an intentional blank balloon without adding an empty lettering layer', async () => {
  const source = input(true, false).replace('id="balloon-1-lettering">' + letter, 'id="balloon-1-lettering">');
  const bytes = Buffer.from(await buildClipPayload(source, transparentPreview).arrayBuffer());
  const {records} = JSON.parse(bytes.subarray(4, 4 + bytes.readUInt32LE(0)).toString('utf8'));
  assert.equal(records.length, 2);
  assert.match(records[1].name, /｜形$/);
});

test('material layers reopen hidden as a group and CLIP separates guide bits from ownership', async () => {
  const part = id => '<g id="material-' + id + '"><image x="0" y="0" width="24" height="20" xlink:href="data:image/png;base64,' + png + '"/></g>';
  const source = items => input(true, true).replace('<g id="balloons">', '<g id="art-materials">' + items + '</g><g id="balloons">');
  const svg = source(part(1) + part(12));
  const {file} = buildMangaPsd(svg, transparentPreview);
  const doc = readPsd(await file.arrayBuffer(), {useImageData: true});
  const group = doc.children[2];
  assert.equal(group.hidden, true);
  assert.equal(group.name, '絵の分解（原寸）');
  assert.deepEqual(group.children.map(layer => !!layer.hidden), [false, true]);
  assert.deepEqual(group.children[0].imageData.data, doc.children[0].imageData.data);
  assert.equal(doc.children[3].children.length, 1);
  const data = Buffer.from(await buildClipPayload(svg, transparentPreview).arrayBuffer());
  const header = JSON.parse(data.subarray(4, 4 + data.readUInt32LE(0)).toString());
  const map = decode(data.subarray(data.length - header.materialBytes));
  assert.equal(map.channels, 1);
  assert.equal(map.data.length, width * height);
  assert.ok(map.data.every(n => n === 130));
  for (const [bad, error] of [[part(12), /透明度/], [part(0) + part(1), /重複/],
    [part(13), /識別子/], [part(1) + part(1), /識別子/], [part(1).replace('x="0"', 'x="1"'), /範囲外/]]) {
    assert.throws(() => buildClipPayload(source(bad), transparentPreview), error);
  }
});

const panelPlan={width,height,regions:[{x:12,y:0,width:12,height},{x:0,y:0,width:12,height}]};
test('panel folders preserve full art, shared lettering and the original editable text',async()=>{
  const source=input(true,true);
  const result=buildMangaPsd(source,transparentPreview,undefined,panelPlan);
  const doc=readPsd(await result.file.arrayBuffer(),{useImageData:true});
  const folders=doc.children.slice(2);
  assert.deepEqual(folders.map(g=>g.name),['01コマ目','02コマ目','枠をまたぐ演出']);
  assert.equal(folders[0].children[0].left,12);
  assert.equal(folders[1].children[0].imageData.data[3],17);
  assert.equal(folders[2].children[0].children[2].text.text,'甲\n乙');
  assert.ok(doc.children[0].hidden);
  const svg=await buildPanelSvg(source,panelPlan).file.text();
  assert.match(svg,/panel-9"[^>]*>.*balloon-1"/);
  assert.equal(svg.split('id="balloon-1"').length,2);
  assert.throws(()=>buildPanelSvg(source,{...panelPlan,width:25}));
  const blob=buildClipPayload(source,transparentPreview,panelPlan);
  const data=Buffer.from(await blob.arrayBuffer());
  const end=4+data.readUInt32LE(0);
  const {panelBytes,records}=JSON.parse(data.subarray(4,end));
  assert.ok(panelBytes);
  assert.deepEqual(records.slice(1).map(r=>r.panel),[9,9]);
  const mask=decode(data.subarray(end+records.reduce((n,r)=>n+r.bytes,0)));
  assert.deepEqual([...mask.data.slice(10,14)],[2,2,1,1]);
});
test('overlap, exclusion and diagonal masks own pixels just once',async()=>{
  const {panelMap,splitArtwork}=await import('../src/lib/panel-folders.js');
  const split=panelMap({...panelPlan,regions:[{x:0,y:0,width,height},{x:0,y:0,width:6,height:6}],
    shared:[{outline:[[0,0],[12,0],[0,12]],exclusions:[[[1,1],[3,1],[3,3],[1,3]]]}]},width,height);
  assert.equal(split.map[1+width],2);
  assert.equal(split.map[10],9);
  assert.equal(split.map[12],1);
  const count=new Uint8Array(width*height);
  for(const [id,p] of splitArtwork(split,{imageData:{width,height,data:raster}})){
    const {width:w,data}=p.imageData;
    for(let i=0;i<data.length/4;i++)if(data[i*4+3]){
      const j=(p.top+Math.floor(i/w))*width+p.left+i%w;
      assert.equal(split.map[j],id);
      assert.deepEqual([...data.slice(4*i,4*i+4)],[...raster.slice(4*j,4*j+4)]);
      count[j]++;
    }
  }
  assert.ok(count.every(n=>n===1));
});

test('the individual dialogue switch keeps the balloon and toggles only its lettering',async()=>{
  const source=input(true,true);
  for(const hideDialogue of [false,true]){
    const plan={...panelPlan,hideDialogue};
    const svg=await buildPanelSvg(source,plan).file.text();
    assert.ok(svg.includes('<g id="balloon-1-body">'));
    assert.ok(svg.includes(hideDialogue?'<g id="balloon-1-lettering" style="display:none">':'<g id="balloon-1-lettering">'));
    const psd=buildMangaPsd(source,transparentPreview,undefined,plan);
    const doc=readPsd(await psd.file.arrayBuffer(),{useImageData:true});
    const [body,letters,editable]=doc.children.find(layer=>layer.name==='枠をまたぐ演出').children[0].children;
    assert.equal(Boolean(body.hidden),false);
    assert.equal(Boolean(letters.hidden),hideDialogue);
    assert.ok(editable.hidden);
    assert.equal(editable.text.text,'甲\n乙');
  }
});
