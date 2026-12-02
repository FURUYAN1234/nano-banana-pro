import assert from 'node:assert/strict';
import test from 'node:test';
import {DOMParser} from '@xmldom/xmldom';
import {initializeCanvas, readPsd} from 'ag-psd';
import {encode} from 'fast-png';
import {embedGeneratedImageMetadata, extractGeneratedImageMetadata} from '../src/lib/generated-image-metadata.js';
import {prepareGeneratedImageSave, prepareGeneratedImageProductionMetadata} from '../src/lib/generated-image-save.js';
import {attachProductionMetadataToSvg, readProductionMetadataFromSvg, readProductionMetadataFromXmp} from '../src/lib/layered-production-metadata.js';
import {buildMangaPsd} from '../src/lib/manga-psd.js';

initializeCanvas(() => {throw Error('Unexpected canvas');},
  (width, height) => ({width, height, data: new Uint8ClampedArray(width * height * 4)}));

function image(shade = 83) {
  const data = new Uint8Array([shade, 180, 215, 255, 75, 60, 47, 255]);
  return 'data:image/png;base64,' + Buffer.from(encode({width: 2, height: 1, channels: 4, data})).toString('base64');
}
const source = image();
const xmlSensitive = '𠮷「海へ！ & <青>」]]> \u0085\u2028\uffff\n"</metadata><x/>"';
function history() {
  return {id: 1, img: source, generatedAt: '2026-10-09T00:00:00Z', modelId: 'gpt-test',
    metadataContext: {provider: 'openai', scenario: xmlSensitive, finalPrompt: '描く ' + xmlSensitive,
      inputImages: [{role: 'reference', dataUrl: source, sourcePageId: '原画&1'}],
      settings: {panel_count: 4, nested: {color: '青', apiKey: 'SECRET_FIXTURE'}}}};
}
function sourceSvg() {
  return '<svg xmlns="http://www.w3.org/2000/svg" width="2" height="1">' +
    '<metadata>{"registration":"kept"}</metadata><defs/><g id="art-raster"><image href="' + source + '"/></g>' +
    '<g id="art-vector" style="display:none"><g id="art-colors"/><g id="art-ink"/></g><g id="balloons"/></svg>';
}
const xmlRoot = xml => new DOMParser({onError() {throw Error('Invalid XML');}}).parseFromString(xml, 'application/xml').documentElement;
const noVectorPreview = () => {throw Error('No vector preview expected.');};

// Parse the PSD image-resources section independently of the writer/library.
function psdResource(bytes, identifier) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const start = 30 + view.getUint32(26);
  const end = start + 4 + view.getUint32(start);
  for (let at = start + 4; at < end;) {
    assert.equal(new TextDecoder().decode(bytes.subarray(at, at + 4)), '8BIM');
    const id = view.getUint16(at + 4);
    const nameLength = 1 + bytes[at + 6];
    const sizeOffset = at + 6 + nameLength + (nameLength % 2);
    const length = view.getUint32(sizeOffset);
    if (id === identifier) return bytes.subarray(sizeOffset + 4, sizeOffset + 4 + length);
    at = sizeOffset + 4 + length + (length % 2);
  }
  return null;
}

test('PNG, editable SVG and PSD image resource 1060 carry the same generation-time record', async () => {
  const item = history();
  const preparing = prepareGeneratedImageProductionMetadata(item, '8.3.9');
  const saving = prepareGeneratedImageSave(item, '8.3.9');
  item.metadataContext.scenario = 'a different selected history';
  item.metadataContext.settings.nested.color = 'red';
  const [record, saved] = await Promise.all([preparing, saving]);
  assert.deepEqual(record, await extractGeneratedImageMetadata(saved.dataUrl));
  assert.equal(record.prompt.scenario, xmlSensitive);
  assert.equal(record.settings.nested.color, '青');
  assert.equal(record.inputs[0].source_page_id, '原画&1');
  assert.doesNotMatch(saved.jsonText, /SECRET_FIXTURE/);
  const svg = await attachProductionMetadataToSvg(new Blob([sourceSvg()], {type: 'image/svg+xml'}), record);
  const savedXml = await svg.text();
  const root = xmlRoot(savedXml);
  assert.deepEqual(readProductionMetadataFromSvg(root), record);
  assert.equal(root.getElementsByTagName('metadata').length, 2);
  assert.equal(root.getElementsByTagName('metadata')[0].textContent, '{"registration":"kept"}');
  assert.equal(root.getElementsByTagName('x').length, 0);
  const psd = buildMangaPsd(savedXml, noVectorPreview);
  const bytes = new Uint8Array(await psd.file.arrayBuffer());
  const xmp = new TextDecoder().decode(psdResource(bytes, 1060));
  assert.deepEqual(readProductionMetadataFromXmp(xmp), record);
  const reopened = readPsd(bytes, {useImageData: true});
  assert.equal(reopened.imageResources.xmpMetadata, xmp);
  assert.deepEqual(reopened.children.map(layer => !!layer.hidden), [false, true, false]);
  assert.deepEqual(Array.from(reopened.imageData.data.slice(0, 4)), [83, 180, 215, 255]);
});

test('an imported official PNG keeps its original generation date, version, script and raw-image hash', async () => {
  const item = history();
  const saved = await prepareGeneratedImageSave(item, '8.3.2');
  const original = JSON.parse(saved.jsonText);
  const imported = {id: 'saved-another-id', img: saved.dataUrl, generatedAt: '2027-01-01T00:00:00Z', modelId: 'wrong',
    metadataContext: {...item.metadataContext, finalPrompt: 'unrelated current editor text'}};
  assert.deepEqual(await prepareGeneratedImageProductionMetadata(imported, '8.3.9'), original);
  const resaved = await prepareGeneratedImageSave(imported, '8.3.9');
  assert.deepEqual(await extractGeneratedImageMetadata(resaved.dataUrl), original);
  assert.equal(resaved.dataUrl, saved.dataUrl);
  const replaced = embedGeneratedImageMetadata(image(84), original);
  await assert.rejects(prepareGeneratedImageProductionMetadata({img: replaced}, '8.3.9'), /ハッシュ/);
  const damaged = Buffer.from(saved.dataUrl.split(',')[1], 'base64');
  const model = damaged.indexOf(Buffer.from('gpt-test'));
  assert.ok(model > 0);
  damaged[model] = 'x'.charCodeAt(0);
  await assert.rejects(prepareGeneratedImageProductionMetadata({img: 'data:image/png;base64,' + damaged.toString('base64')}, '8.3.9'), /チェックサム/);
});

test('schema-3 official records before the record type field stay schema-3 and private imported fields cannot travel', async () => {
  const legacy = await prepareGeneratedImageProductionMetadata(history(), '6.6');
  legacy.schema_version = 3;
  delete legacy.record_type;
  delete legacy.reference_context;
  legacy.privacy.omitted_fields = ['character_analysis', 'background_analysis.location', 'background_analysis.spatial_type',
    'background_analysis.lighting', 'background_analysis.objects', 'background_analysis.mood'];
  const imported = structuredClone(legacy);
  imported.inputs[0].raw_image = 'SECRET_RAW';
  imported.untrusted = {credential: 'SECRET_UNKNOWN'};
  imported.settings.nested.authorization = 'SECRET_HEADER';
  imported.settings.nested.token = 'SECRET_TOKEN';
  imported.settings.nested.requestHeaders = {'X-Test': 'SECRET_HEADER_VALUE'};
  const saved = await prepareGeneratedImageProductionMetadata({img: embedGeneratedImageMetadata(source, imported)}, 'current');
  assert.deepEqual(saved, legacy);
  const spoof = {...imported, software: {...imported.software, repository: 'https://example.invalid/'}};
  await assert.rejects(prepareGeneratedImageProductionMetadata({img: embedGeneratedImageMetadata(source, spoof)}, 'current'), /制作情報形式/);
});

test('reattaching replaces just the named record, including Unicode XML prologs, and legacy SVG can still make a PSD', async () => {
  const legacy = '\uFEFF<?xml version="1.0" encoding="UTF-8"?>\n' + sourceSvg();
  const svg = new Blob([legacy], {type: 'image/svg+xml'});
  const oldPsd = buildMangaPsd(legacy, noVectorPreview);
  assert.equal(psdResource(new Uint8Array(await oldPsd.file.arrayBuffer()), 1060), null);
  const one = await prepareGeneratedImageProductionMetadata(history(), 'v1');
  const other = await prepareGeneratedImageProductionMetadata(history(), 'v2');
  const first = await attachProductionMetadataToSvg(svg, one);
  const second = await attachProductionMetadataToSvg(first, other);
  const root = xmlRoot(await second.text());
  assert.equal(root.getElementsByTagName('metadata').length, 2);
  assert.deepEqual(readProductionMetadataFromSvg(root), other);
  const block = root.getElementsByTagName('metadata')[1];
  root.appendChild(block.cloneNode(true));
  assert.throws(() => readProductionMetadataFromSvg(root), /重複/);
});

test('old images with no stored context carry honest missing fields and an aborted save does not proceed', async () => {
  const old = {id: 'legacy-without-time', img: source};
  const record = await prepareGeneratedImageProductionMetadata(old, 'current');
  assert.equal(record.generated_at, null);
  assert.equal(record.settings.generation_context_evidence, 'unavailable');
  assert.equal(record.prompt.scenario, '');
  assert.equal(record.output.content_sha256, record.generation_id.replace('urn:sha256:', ''));
  await assert.rejects(prepareGeneratedImageProductionMetadata(old, 'current', AbortSignal.abort()), {name: 'AbortError'});
});
