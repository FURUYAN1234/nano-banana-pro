import {DOMParser} from '@xmldom/xmldom';
import {parseGeneratedImageRecord, sanitizeGeneratedImageRecord, serializeGeneratedImageMetadata} from './generated-image-metadata.js';

const svgNamespace = 'http://www.w3.org/2000/svg';
const recordNamespace = 'https://furuyan1234.github.io/nano-banana-pro/metadata/1.0/';
const metadataId = 'furu-production-metadata';
const marker = '<metadata id="' + metadataId + '"';
const encoder = new TextEncoder();

function parseXml(text) {
  return new DOMParser({onError() { throw Error('制作情報のXMLを読み取れませんでした。'); }})
    .parseFromString(text, 'application/xml');
}

function readRecord(element) {
  const values = element.getElementsByTagNameNS(recordNamespace, 'productionRecord');
  if (values.length !== 1 || !values[0].childNodes.length ||
    Array.from(values[0].childNodes).some(node => node.nodeType !== 3 && node.nodeType !== 4))
    throw Error('制作情報のレコードを一意に読み取れませんでした。');
  return parseGeneratedImageRecord(values[0].textContent);
}

export function productionMetadataXmp(metadata) {
  // JSON escapes CR/LF within strings. Escape the remaining characters that an
  // XML reader may reject or normalize, without changing the decoded JSON.
  const text = serializeGeneratedImageMetadata(sanitizeGeneratedImageRecord(metadata))
    .replace(/[\u0085\u2028\u2029\ufffe\uffff]/g, c => '\\u' + c.charCodeAt(0).toString(16).padStart(4, '0'))
    .replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');
  return '<x:xmpmeta xmlns:x="adobe:ns:meta/"><rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#">' +
    '<rdf:Description rdf:about="" xmlns:furu="' + recordNamespace + '"><furu:productionRecord>' +
    text + '</furu:productionRecord></rdf:Description></rdf:RDF></x:xmpmeta>';
}

export function readProductionMetadataFromXmp(text) {
  return readRecord(parseXml(text).documentElement);
}

export function readProductionMetadataFromSvg(root) {
  const nodes = Array.from(root.childNodes).filter(node => node.nodeType === 1 && node.namespaceURI === svgNamespace &&
    node.localName === 'metadata' && node.getAttribute('id') === metadataId);
  if (nodes.length > 1) throw Error('SVGの制作情報が重複しています。');
  return nodes.length ? readRecord(nodes[0]) : null;
}

// A full-size page may have hundreds of thousands of vector paths. Only read the
// SVG opening tag and our own record; reuse the original artwork bytes as a Blob slice.
async function prefixBytes(file, find) {
  for (let size = 4096; ; size *= 2) {
    const prefix = new TextDecoder('utf-8', {ignoreBOM: true}).decode(await file.slice(0, size).arrayBuffer());
    const match = find(prefix);
    if (match) return encoder.encode(match).byteLength;
    if (size >= file.size) throw Error('制作情報の格納先をSVGに確認できませんでした。');
  }
}

export async function attachProductionMetadataToSvg(file, metadata) {
  const clean = sanitizeGeneratedImageRecord(metadata);
  let start = await prefixBytes(file, text => text.match(/^\s*(?:<\?xml[^?]*\?>\s*)?<svg\b(?:[^<>"']|"[^"]*"|'[^']*')*>/)?.[0]);
  const throughMetadata = text => {
    const end = text.indexOf('</metadata>');
    return end < 0 ? null : text.slice(0, end + '</metadata>'.length);
  };
  // Existing readers of the exporter's first, unnamed metadata element still see
  // its background-edit JSON. The production record is a different property.
  if ((await file.slice(start, start + '<metadata>'.length).text()) === '<metadata>')
    start += await prefixBytes(file.slice(start), throughMetadata);
  const body = file.slice(start);
  const existing = (await body.slice(0, marker.length).text()) === marker;
  const previousLength = existing ? await prefixBytes(body, throughMetadata) : 0;
  const block = new Blob([marker, ' xmlns="', svgNamespace, '">', productionMetadataXmp(clean), '</metadata>']);
  const result = new Blob([file.slice(0, start), block, body.slice(previousLength)], {type: file.type || 'image/svg+xml'});
  const stored = readRecord(parseXml(await result.slice(start, start + block.size).text()).documentElement);
  if (serializeGeneratedImageMetadata(stored) !== serializeGeneratedImageMetadata(clean)) throw Error('SVGの制作情報が原稿と一致しません。');
  return result;
}

export async function removeMetadataFromLayeredSvg(file) {
  const source = await file.text();
  return new Blob([source.replace(/<metadata(?=\s|>)[^>]*>[\s\S]*?<\/metadata>/g, '')], {type: 'image/svg+xml'});
}
