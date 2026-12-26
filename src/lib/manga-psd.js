import {DOMParser, XMLSerializer} from '@xmldom/xmldom';
import {decode as decodePng, encode as encodePng} from 'fast-png';
import {readPsd, writePsdUint8Array} from 'ag-psd';
import {photoshopShape} from './manga-psd-path.js';
import {productionMetadataXmp, readProductionMetadataFromSvg, readProductionMetadataFromXmp} from './layered-production-metadata.js';
import {serializeGeneratedImageMetadata} from './generated-image-metadata.js';

const inkscape = 'http://www.inkscape.org/namespaces/inkscape';
const ns = 'http://www.w3.org/2000/svg';
const serializer = new XMLSerializer();
const xml = node => serializer.serializeToString(node);
const elements = node => Array.from(node.childNodes).filter(child => child.nodeType === 1);
const nameOf = node => node.getAttributeNS(inkscape, 'label') || node.getAttribute('id');

function svg(width, height, contents, bounds = [0, 0, width, height]) {
  return '<svg xmlns="' + ns + '" xmlns:xlink="http://www.w3.org/1999/xlink" xmlns:inkscape="' + inkscape +
    '" width="' + width + '" height="' + height + '" viewBox="' + bounds.join(' ') + '">' + contents + '</svg>';
}

function rasterImage(image, width, height) {
  const href = image?.getAttributeNS('http://www.w3.org/1999/xlink', 'href') || image?.getAttribute('href') || '';
  const prefix = 'data:image/png;base64,';
  if (!href.startsWith(prefix)) throw Error('フキダシのない原寸PNGを読み込めませんでした。');
  const encoded = atob(href.slice(prefix.length));
  const bytes = Uint8Array.from(encoded, character => character.charCodeAt(0));
  const png = decodePng(bytes);
  if (png.width !== width || png.height !== height || png.depth !== 8 || ![3, 4].includes(png.channels))
    throw Error('原寸PNGのチャンネルまたは寸法が一致しません。');
  if (png.channels === 4) return {width, height, data: new Uint8ClampedArray(png.data.buffer, png.data.byteOffset, png.data.byteLength)};
  const data = new Uint8ClampedArray(width * height * 4);
  for (let i = 0, j = 0; i < png.data.length; i += 3, j += 4) {
    data[j] = png.data[i]; data[j+1] = png.data[i+1]; data[j+2] = png.data[i+2]; data[j+3] = 255;
  }
  return {width, height, data};
}

function fillColor(value) {
  if (value === 'white') return {r: 255, g: 255, b: 255};
  if (!value || value === 'black') return {r: 0, g: 0, b: 0};
  if (!/^#[a-f\d]{6}$/i.test(value)) throw Error('フキダシの色を変換できませんでした。');
  const rgb = Number.parseInt(value.slice(1), 16);
  return {r: rgb >> 16, g: rgb >> 8 & 255, b: rgb & 255};
}

function position(node) {
  const transforms = [];
  let current = node;
  while (current?.nodeType === 1) {
    if (current.hasAttribute('transform')) transforms.unshift(current.getAttribute('transform'));
    current = current.parentNode;
  }
  return transforms.join(' ');
}

function nativeShape(node, name, render, width, height) {
  const {paths, bounds, data} = photoshopShape(node.getAttribute('d'), position(node));
  if (!paths.length) return null;
  const left = Math.max(0, Math.floor(bounds[0]) - 1), top = Math.max(0, Math.floor(bounds[1]) - 1);
  const right = Math.min(width, Math.ceil(bounds[2]) + 1), bottom = Math.min(height, Math.ceil(bounds[3]) + 1);
  if (right <= left || bottom <= top) return null;
  const fill = node.getAttribute('fill') || 'black';
  const color = fillColor(fill);
  const rule = node.getAttribute('fill-rule') === 'evenodd' ? 'evenodd' : 'nonzero';
  if (rule === 'evenodd') for (const path of paths) path.fillRule = 'even-odd';
  const content = '<path fill="' + fill + '" fill-rule="' + rule + '" d="' + data + '"/>';
  const imageData = render(svg(right - left, bottom - top, content, [left, top, right - left, bottom - top]));
  return {name, left, top, imageData, vectorFill: {type: 'color', color}, vectorMask: {paths}};
}

function nativeText(textNode, glyphs, index) {
  const spans = Array.from(textNode.getElementsByTagName('tspan'));
  if (!spans.length || !glyphs.length) return null;
  const fontSize = Number(textNode.getAttribute('font-size'));
  const vertical = textNode.getAttribute('writing-mode') === 'tb';
  const firstX = Number(spans[0].getAttribute('x')), firstY = Number(spans[0].getAttribute('y'));
  // The lettering worker emits page-local translations for every balloon.
  const offsets = [...position(textNode).matchAll(/translate\(\s*([-\d.]+)(?:[ ,]+([-\d.]+))?\s*\)/g)];
  const x = offsets.reduce((v, match) => v + Number(match[1]), firstX);
  const y = offsets.reduce((v, match) => v + Number(match[2] || 0), firstY);
  const gapAttr = vertical ? 'x' : 'y';
  const gaps = spans.slice(1).map((span, i) => Math.abs(Number(span.getAttribute(gapAttr)) - Number(spans[i].getAttribute(gapAttr))));
  gaps.sort((a, b) => a-b);
  const leading = gaps.length ? gaps[Math.floor(gaps.length/2)] : fontSize * 1.2;
  // Save a preview for editors which display TySh before recomputing installed-font metrics.
  const preview = compositeShapes(glyphs);
  return {name: '編集用台詞（文字）', hidden: true, ...preview,
    text: {index, text: spans.map(span => span.textContent).join('\r'), orientation: vertical ? 'vertical' : 'horizontal',
      transform: [1, 0, 0, 1, x, y], style: {font: {name: 'YuMincho-Demibold'}, fontSize,
        autoLeading: false, leading, fillColor: {r: 0, g: 0, b: 0}}, antiAlias: 'smooth'}};
}

function compositeShapes(layers) {
  const left = Math.min(...layers.map(layer => layer.left)), top = Math.min(...layers.map(layer => layer.top));
  const width = Math.max(...layers.map(layer => layer.left + layer.imageData.width)) - left;
  const height = Math.max(...layers.map(layer => layer.top + layer.imageData.height)) - top;
  const dest = {width, height, data: new Uint8ClampedArray(width * height * 4)};
  for (const layer of layers) over(dest, layer.imageData, layer.left - left, layer.top - top);
  return {left, top, imageData: dest};
}

function over(dest, source, dx, dy) {
  for (let y = 0; y < source.height; y++) {
    let i = y * source.width * 4, j = ((dy + y) * dest.width + dx) * 4;
    for (let x = 0; x < source.width; x++, i += 4, j += 4) {
      const a = source.data[i+3] / 255;
      if (!a) continue;
      const behind = dest.data[j+3] / 255 * (1 - a), alpha = a + behind;
      for (let c = 0; c < 3; c++) dest.data[j+c] = (source.data[i+c] * a + dest.data[j+c] * behind) / alpha;
      dest.data[j+3] = alpha * 255;
    }
  }
}

function artOpacity(group, raster) {
  if (group.hasAttribute('opacity')) return {opacity: Number(group.getAttribute('opacity'))};
  if (!group.hasAttribute('mask')) return {};
  const data = new Uint8ClampedArray(raster.data.length);
  for (let i = 0; i < data.length; i += 4) {
    data[i] = data[i+1] = data[i+2] = raster.data[i+3];
    data[i+3] = 255;
  }
  return {mask: {defaultColor: 0, imageData: {...raster, data}}};
}

function readLayeredPage(source) {
  const doc = new DOMParser().parseFromString(source.replace(/^\uFEFF/, ''), 'image/svg+xml');
  const root = doc.documentElement;
  const width = Number(root.getAttribute('width')), height = Number(root.getAttribute('height'));
  if (!Number.isInteger(width) || !Number.isInteger(height) || Math.min(width,height) <= 0 ||
    Math.max(width,height) > 30000 || width * height > 32000000) throw Error('この原稿の寸法はレイヤー付き保存の範囲外です。');
  const groups = elements(root);
  const byId = (nodes, id) => {
    const node = nodes.find(child => child.getAttribute('id') === id);
    if (!node) throw Error('変換元のレイヤー「' + id + '」を確認できませんでした。');
    return node;
  };
  const base = rasterImage(elements(byId(groups, 'art-raster'))[0], width, height);
  return {root, width, height, groups, byId, base};
}

function readBalloon(bubble, byId) {
  const groups = elements(elements(bubble)[0]);
  const id = bubble.getAttribute('id');
  return {body: byId(groups, id + '-body'), lettering: byId(groups, id + '-lettering')};
}


// Read only the named, cropped PNG layers emitted by the manga worker.
// Older SVGs have no such group and retain their original export layout.
function* readMaterials(groups,width,height) {
  const group=groups.find(node=>node.getAttribute('id')==='art-materials');
  if(!group)return;
  const seen=new Set();
  for(const part of elements(group)){
    const id=Number(/^material-([0-9]+)$/.exec(part.getAttribute('id'))?.[1]);
    const image=elements(part)[0];
    if(!Number.isInteger(id)||id>12||seen.has(id)||image?.localName!=='image')throw Error('分解レイヤーの識別子が不正です。');
    seen.add(id);
    const [left,top,w,h]=['x','y','width','height'].map(key=>Number(image.getAttribute(key)));
    if(![left,top,w,h].every(Number.isInteger)||left<0||top<0||w<1||h<1||left+w>width||top+h>height)
      throw Error('分解レイヤーの位置が原稿の範囲外です。');
    yield {id,layer:{name:nameOf(part),left,top,hidden:id===12,imageData:rasterImage(image,w,h)}};
  }
}

// A single byte per pixel avoids transferring a stack of full-size bitmaps
// to the native process. Zero is transparent. Bit 7 marks the optional guide.
function clipMaterials(groups,base){
  const {width,height}=base;
  let map;
  for(const {id,layer} of readMaterials(groups,width,height)){
    map??=new Uint8Array(width*height);
    const {left,top,imageData:{width:w,height:h,data}}=layer;
    for(let y=0;y<h;y++)for(let x=0;x<w;x++){
      if(!data[4*(y*w+x)+3])continue;
      const i=(y+top)*width+x+left;
      if(id===12)map[i]|=128;
      else {
        if(map[i]&127)throw Error('分解画像の画素に重複があります。');
        map[i]|=id+1;
      }
    }
  }
  if(!map)return new Uint8Array();
  for(let i=0;i<map.length;i++){
    if(Boolean(map[i]&127)!==Boolean(base.data[4*i+3]))throw Error('原寸画像と分解層の透明度が一致しません。');
  }
  return encodePng({width,height,depth:8,channels:1,data:map});
}

export function buildClipPayload(source, render) {
  const {root, width, height, groups, byId, base} = readLayeredPage(source);
  const production = readProductionMetadataFromSvg(root);
  if (width > 8192 || height > 8192 || width * height > 16_000_000)
    throw Error('CLIPの保存上限は一辺8192px、1600万画素です。');
  const renders = [{name: '絵（フキダシなし・原寸）', left: 0, top: 0, imageData: base}];
  for (const bubble of elements(byId(groups, 'balloons'))) {
    const {body, lettering} = readBalloon(bubble, byId);
    const name = nameOf(bubble);
    const countBefore = renders.length;
    // The CLIP writer stacks successive records below each other.
    for (const [label, group] of [['セリフ', lettering], ['形', body]]) {
      const shapes = Array.from(group.getElementsByTagName('path'))
        .map(node => nativeShape(node, '', render, width, height)).filter(Boolean);
      if (shapes.length) {
        const live = group === lettering && group.getElementsByTagName('text')[0];
        const text = live && Array.from(live.getElementsByTagName('tspan'), span => span.textContent).join('\n');
        const dialogue = text && text.length <= 400 ? {text, vertical: live.getAttribute('writing-mode') === 'tb'} : undefined;
        renders.push({name: name + '｜' + label, ...compositeShapes(shapes), dialogue});
      }
    }
    if (renders.length === countBefore) throw Error(name + 'を保存用のレイヤーに変換できませんでした。');
  }
  const images = renders.map(({imageData}) => encodePng({
    ...imageData, data: new Uint8Array(imageData.data.buffer, imageData.data.byteOffset, imageData.data.byteLength),
    depth: 8, channels: 4,
  }));
  const records = renders.map(({name, left, top, dialogue}, i) => ({name, left, top, dialogue, bytes: images[i].byteLength}));
  const materials = clipMaterials(groups, base);
  const manifest = new TextEncoder().encode(JSON.stringify({width, height, records, ...(materials.length && {materialBytes: materials.length}), productionBytes: production ? new TextEncoder().encode(serializeGeneratedImageMetadata(production)).length : 0}));
  const header = new DataView(new ArrayBuffer(4));
  header.setUint32(0, manifest.byteLength, true);
  const record = production ? new TextEncoder().encode(serializeGeneratedImageMetadata(production)) : new Uint8Array();
  return new Blob([header.buffer, manifest, ...images, materials, record], {type: 'application/vnd.furu.clip-layers'});
}

// This consumes the verified SVG from the same save session. Each vector source
// stays embedded, including tile clips, tapered line outlines and width data.
export function buildMangaPsd(source, render, onProgress = () => {}) {
  const {root, width, height, groups, byId, base} = readLayeredPage(source);
  const production = readProductionMetadataFromSvg(root);
  const paper = {name: '絵（原寸ラスター・フキダシなし）', imageData: base};
  const composite = {...base, data: base.data.slice()};
  const art = byId(groups, 'art-vector');
  const defs = elements(groups.find(child => child.localName === 'defs'));
  const linkedFiles = [];
  const objects = [];
  for (const [id, name, filename] of [['art-colors', '塗り', 'art-colors.svg'], ['art-ink', '線', 'art-lines.svg']]) {
    onProgress('絵の' + name + 'をベクターとして格納中');
    const group = byId(elements(art), id);
    if (!group.getElementsByTagName('path').length) continue;
    const resources = defs.filter(node => id === 'art-colors' ? node.localName === 'clipPath' : node.localName === 'path-effect');
    const vector = svg(width, height, '<defs>' + resources.map(xml).join('') + '</defs>' + xml(group));
    const objectId = crypto.randomUUID();
    linkedFiles.push({id: objectId, name: filename, type: 'svg ', data: new TextEncoder().encode(vector)});
    objects.push({name, imageData: render(vector), placedLayer: {id: objectId, type: 'vector',
      width, height, transform: [0, 0, width, 0, width, height, 0, height],
      resolution: {units: 'Density', value: 72}}});
  }
  const ink=groups.find(g=>g.getAttribute('id')==='precise-ink');
  if(ink) {
    const copy=ink.cloneNode(true);
    copy.removeAttribute('style');
    const vector=svg(width,height,xml(copy));
    const id=crypto.randomUUID();
    linkedFiles.push({id,name:'precise-ink.svg',type:'svg ',data:new TextEncoder().encode(vector)});
    objects.push({name:'高精細ペン線（CLIPと共通の抽出）',hidden:true,imageData:render(vector),placedLayer:{
      id,type:'vector',width,height,transform:[0,0,width,0,width,height,0,height],resolution:{units:'Density',value:72}}});
  }
  const vectors = {name: '絵（ベクター・フキダシなし）', children: objects, hidden: true, opened: false,
    blendMode: 'normal', ...artOpacity(art, base)};
  const bubbles = [];
  let matches = 0;
  for (const bubble of elements(byId(groups, 'balloons'))) {
    const number = bubbles.length + 1;
    onProgress('フキダシ ' + number + ' の形と台詞を格納中');
    const {body, lettering} = readBalloon(bubble, byId);
    const bodyLayers = Array.from(body.getElementsByTagName('path')).map((node, i) =>
      nativeShape(node, i ? '内側' : '輪郭としっぽ', render, width, height)).filter(Boolean);
    const glyphs = Array.from(lettering.getElementsByTagName('path')).map((node, i) =>
      nativeShape(node, '字形 ' + (i+1), render, width, height)).filter(Boolean);
    for (const shape of [...bodyLayers, ...glyphs]) over(composite, shape.imageData, shape.left, shape.top);
    const children = [{name: '形としっぽ', children: bodyLayers, opened: false}, {name: '印刷字形', children: glyphs, opened: false}];
    const live = lettering.getElementsByTagName('text')[0];
    const textLayer = live && nativeText(live, glyphs, matches);
    if (textLayer) { children.push(textLayer); matches++; }
    bubbles.push({name: nameOf(bubble), children, opened: false});
  }
  onProgress('PSDを書き出し中');
  const balloons = {name: 'フキダシ（ベクター）', children: bubbles, opened: false};
  const imageResources = production ? {xmpMetadata: productionMetadataXmp(production)} : undefined;
  const parts=Array.from(readMaterials(groups,width,height),entry=>entry.layer);
  const children=[paper,vectors];
  if(parts.length)children.push({name:'絵の分解（原寸）',hidden:true,opened:false,children:parts});
  children.push(balloons);
  const bytes = writePsdUint8Array({width, height, imageData: composite, children, linkedFiles, imageResources},
    {noBackground: true, invalidateTextLayers: true});
  onProgress('PSDのレイヤーと原寸を検査中');
  const check = readPsd(bytes, {skipLayerImageData: true, skipCompositeImageData: true, skipThumbnail: true, skipLinkedFilesData: true});
  if (production && (!check.imageResources?.xmpMetadata ||
    serializeGeneratedImageMetadata(readProductionMetadataFromXmp(check.imageResources.xmpMetadata)) !== serializeGeneratedImageMetadata(production)))
    throw Error('PSDの制作情報を生成時の記録と照合できませんでした。');
  const [baseCheck, vectorCheck] = check.children || [];
  const balloonCheck = check.children?.at(-1);
  if(parts.length){
    const group=check.children?.[2];
    if(!group?.hidden || group.children?.length!==parts.length || parts.some((p,i)=>{
      const item=group.children[i];
      return item.name!==p.name || Boolean(item.hidden)!==p.hidden || item.left!==p.left || item.top!==p.top;
    }))throw Error('PSDの分解レイヤーの名前、表示状態、位置を確認できませんでした。');
  }
  if (check.width !== width || check.height !== height || check.children?.length !== children.length || !baseCheck || baseCheck.hidden ||
    !vectorCheck?.hidden || balloonCheck?.hidden || balloonCheck?.children?.length !== bubbles.length ||
    vectorCheck.children?.length !== objects.length || (check.linkedFiles || []).length !== linkedFiles.length ||
    (vectorCheck.children || []).some((layer, index) => layer.placedLayer?.type !== 'vector' ||
      !check.linkedFiles.some(file => file.id === layer.placedLayer.id && file.name === linkedFiles[index].name)))
    throw Error('PSDの原寸、レイヤーまたは埋め込みベクターを確認できませんでした。');
  for (const [i, bubble] of bubbles.entries()) {
    const expected = bubble.children.find(layer => layer.text);
    const actual = balloonCheck.children[i].children?.find(layer => layer.text);
    if (!expected && !actual) continue;
    if (!expected || !actual?.hidden || actual.text.index !== expected.text.index ||
      actual.text.orientation !== expected.text.orientation || actual.text.text !== expected.text.text.replace(/\r\n?/g, '\n'))
      throw Error('PSDのフキダシと編集用台詞の対応を確認できませんでした。');
  }
  return {file: new Blob([bytes], {type: 'image/vnd.adobe.photoshop'}), balloonCount: bubbles.length, editableTextCount: matches};
}
