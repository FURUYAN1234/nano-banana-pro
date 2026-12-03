import assert from 'node:assert/strict';
import {createHash, randomUUID} from 'node:crypto';
import {promises as fs} from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import {setTimeout as delay} from 'node:timers/promises';
import {writePsdBuffer} from 'ag-psd';
import {startBridge} from '../src/bridge.mjs';
import {createFinalImageSaver, createGeneratedImageNames, prepareGeneratedImageSave} from '../../src/lib/generated-image-save.js';
import {createLocalLayeredOutput} from '../../src/lib/local-layered-output.js';

const serviceToken = 'local-export-service-fixture';
const svgNamespace = 'http://www.w3.org/2000/svg';
const inkscape = 'http://www.inkscape.org/namespaces/inkscape';
const svg = Buffer.from(
  '<svg xmlns="' + svgNamespace + '" xmlns:xlink="http://www.w3.org/1999/xlink" xmlns:inkscape="' + inkscape + '" width="2" height="2" viewBox="0 0 2 2">' +
  '<metadata id="furu-production-metadata" xmlns="' + svgNamespace + '"><x:xmpmeta xmlns:x="adobe:ns:meta/"><rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#">' +
  '<rdf:Description rdf:about="" xmlns:furu="https://furuyan1234.github.io/nano-banana-pro/metadata/1.0/"><furu:productionRecord>{}</furu:productionRecord></rdf:Description></rdf:RDF></x:xmpmeta></metadata>' +
  '<defs><inkscape:path-effect id="width-1" effect="powerstroke"/></defs>' +
  '<g id="art-raster" inkscape:groupmode="layer"><image xlink:href="data:image/png;base64,iVBORw0KGgo="/></g>' +
  '<g id="art-vector" inkscape:groupmode="layer"><path d="M0 0 L2 2"/></g><g id="balloons" inkscape:groupmode="layer"></g></svg>');
const imageData = {width: 2, height: 2, data: new Uint8ClampedArray(16).fill(255)};
const psd = writePsdBuffer({width: 2, height: 2, imageData, children: [{name: 'Image', imageData}]});
const mediaTypes = {svg: 'image/svg+xml;charset=utf-8', psd: 'image/vnd.adobe.photoshop', png: 'image/png'};
const sha256 = bytes => createHash('sha256').update(bytes).digest('hex');

async function waitFor(check) {
  for (let attempt = 1; ; attempt++) {
    try { return await check(); }
    catch (error) {
      if (attempt >= 40) throw error;
      await delay(25);
    }
  }
}

async function openFixture(t) {
  const downloadsDirectory = await fs.mkdtemp(path.join(process.env.MANGA_MCP_TEST_ROOT || os.tmpdir(), 'manga-direct-save-'));
  t.after(() => fs.rm(downloadsDirectory, {recursive: true, force: true}));
  const bridge = await startBridge({
    store: {async rejectLinkedFile(file) { assert.equal(file, downloadsDirectory); }},
    jobs: {downloadsDirectory},
    appRoot: '.',
    distDirectory: '.',
    port: 0,
    mcpHttp: {token: serviceToken, assertCanStop: async () => {}, stop: () => bridge.close()},
  });
  t.after(() => bridge.close());
  const request = (url, {method = 'GET', token, body, headers} = {}) => fetch(bridge.origin + url, {
    method, body, headers: {...(token ? {Authorization: 'Bearer ' + token} : {}),
      ...Object.fromEntries(Object.entries(headers ?? {}).filter(([,value]) => value !== undefined))},
  });
  const manualPage = token => request('/service/manual-page', {method: 'POST', token});
  const session = (ticket, headers) => request('/local-export/session', {
    method: 'POST', token: ticket, body: '{}',
    headers: {Origin: bridge.origin, 'Content-Type': 'application/json', ...headers},
  });
  const issue = async () => {
    const response = await manualPage(serviceToken);
    assert.equal(response.status, 200);
    const reply = await response.json();
    assert.deepEqual(Object.keys(reply), ['url']);
    assert.ok(!reply.url.includes(serviceToken));
    const url = new URL(reply.url);
    assert.equal(url.origin, bridge.origin);
    assert.equal(url.pathname, '/nano-banana-pro/');
    const ticket = new URLSearchParams(url.hash.slice(1)).get('exportTicket');
    assert.match(ticket, /^[\w-]{43}$/);
    return ticket;
  };
  const authorize = async () => {
    const response = await session(await issue());
    assert.equal(response.status, 200);
    const reply = await response.json();
    assert.deepEqual(Object.keys(reply), ['token']);
    return reply.token;
  };
  const file = (id, options) => request('/local-export/file/' + id, options);
  const headers = (format, name, extra) => ({
    Origin: bridge.origin,
    'Content-Type': mediaTypes[format],
    'X-Export-Format': format,
    'X-Export-Name': encodeURIComponent(name),
    ...extra,
  });
  const upload = (token, id, format, name, body, extra) =>
    file(id, {method: 'POST', token, body, headers: headers(format, name, extra)});
  return {bridge, downloadsDirectory, request, manualPage, session, issue, authorize, file, headers, upload};
}

test('authenticated local manual page exchanges its same-origin ticket once and keeps its bearer separate', async t => {
  const {bridge, manualPage, session, issue, file, request} = await openFixture(t);
  assert.equal((await manualPage()).status, 401);
  const ticket = await issue();
  assert.equal((await session(ticket, {Origin: 'https://example.test'})).status, 403);
  assert.equal((await session(ticket, {Origin: undefined})).status, 403);
  const attempts = await Promise.all([session(ticket), session(ticket)]);
  assert.deepEqual(attempts.map(response => response.status).sort(), [200, 401]);
  const {token} = await attempts.find(response => response.ok).json();
  assert.equal((await manualPage(token)).status, 401);
  assert.equal((await file(randomUUID(), {token: serviceToken})).status, 401);
  assert.equal((await file(randomUUID(), {token, headers: {Origin: 'https://example.test'}})).status, 403);
  assert.equal((await request('/mcp-bridge/next', {token})).status, 401);
  assert.equal((await session(serviceToken, {Origin: bridge.origin})).status, 401);
});

test('automatic PNG saves through the Windows service and confirms the embedded bytes without a browser download', async t => {
  const {bridge, downloadsDirectory, issue, authorize, upload} = await openFixture(t);
  const image = {
    id: 1,
    img: 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAusB9Wl2nKsAAAAASUVORK5CYII=',
    metadataContext: {provider: 'openai', scenario: 'Topic: 保存テスト', finalPrompt: '保存テスト'},
  };
  const prepared = await prepareGeneratedImageSave(image, '8.3.10-test');
  const location = new URL(bridge.origin + '/nano-banana-pro/#exportTicket=' + await issue());
  const browser = {location, history: {replaceState() {}}, crypto: {randomUUID},
    fetch: (url, options) => fetch(bridge.origin + url, {...options, headers: {...options.headers, Origin: bridge.origin}})};
  browser.top = browser.self = browser;
  const localOutput = createLocalLayeredOutput(browser);
  let browserDownloads = 0;
  const save = createFinalImageSaver({
    prepare: async () => prepared, localOutput, download: () => { browserDownloads += 1; },
  });
  assert.equal(await save(image, '8.3.10-test', () => true), 'saved');
  assert.equal(await save(image, '8.3.10-test', () => true), 'duplicate');
  assert.equal(browserDownloads, 0);
  assert.deepEqual(await fs.readdir(downloadsDirectory), [prepared.filename]);
  assert.equal(sha256(await fs.readFile(path.join(downloadsDirectory, prepared.filename))), prepared.savedPngSha256);

  const token = await authorize();
  const corrupt = Buffer.from(prepared.dataUrl.split(',')[1], 'base64').subarray(0, -1);
  const response = await upload(token, randomUUID(), 'png', '不完全.png', corrupt);
  assert.equal(response.status, 400);
  assert.deepEqual(await fs.readdir(downloadsDirectory), [prepared.filename]);
});

test('SVG and PSD write once, verify exact bytes, and preserve same-name originals', async t => {
  const {authorize, downloadsDirectory, file, upload} = await openFixture(t);
  const token = await authorize();
  for (const [format, bytes] of [['svg', svg], ['psd', psd]]) {
    const id = randomUUID(), name = '校正ページ.' + format;
    await fs.writeFile(path.join(downloadsDirectory, name), 'original');
    const response = await upload(token, id, format, name, bytes);
    assert.equal(response.status, 200, await response.clone().text());
    const receipt = await response.json();
    assert.equal(receipt.requestedName, name);
    assert.notEqual(receipt.filename, name);
    assert.deepEqual(receipt, {id, format, requestedName: name, filename: receipt.filename, bytes: bytes.length, sha256: sha256(bytes)});
    assert.deepEqual(await fs.readFile(path.join(downloadsDirectory, receipt.filename)), bytes);
    assert.equal(await fs.readFile(path.join(downloadsDirectory, name), 'utf8'), 'original');
    assert.deepEqual(await (await file(id, {token})).json(), receipt);
    assert.deepEqual(await (await upload(token, id, format, name, bytes)).json(), receipt);
    assert.equal((await (await upload(token, id, format, name, bytes.subarray(0, bytes.length - 1))).json()).error.code,
      'EXPORT_ID_CONFLICT');
  }
  assert.equal((await fs.readdir(downloadsDirectory)).length, 4);
});

test('accepts the longest app title and reserves space for a collision suffix in a 255-byte component', async t => {
  const {authorize, downloadsDirectory, upload} = await openFixture(t);
  const token = await authorize();
  const title = '𠮷'.repeat(48);
  const {filename} = createGeneratedImageNames({saveWorkTitle: title + '切り捨て'});
  assert.ok(filename.startsWith(title + '_001ページ_'));
  for (const [format, bytes] of [['svg', svg], ['psd', psd]]) {
    const name = filename.replace(/\.png$/, '.' + format);
    assert.ok(Buffer.byteLength(name) > 225);
    for (const expected of [name, name.replace(/\.[^.]+$/, ' (2).' + format)]) {
      const response = await upload(token, randomUUID(), format, name, bytes);
      assert.equal(response.status, 200, await response.clone().text());
      assert.equal((await response.json()).filename, expected);
      assert.deepEqual(await fs.readFile(path.join(downloadsDirectory, expected)), bytes);
    }
  }

  const maxName = 'a'.repeat(244) + '.svg';
  assert.equal((await upload(token, randomUUID(), 'svg', maxName, svg)).status, 200);
  const oversized = 'a' + maxName;
  const response = await upload(token, randomUUID(), 'svg', oversized, svg);
  assert.equal(response.status, 400);
  assert.equal((await response.json()).error.code, 'EXPORT_NAME_INVALID');
  assert.equal((await fs.readdir(downloadsDirectory)).length, 5);
});

test('rejects traversal, reserved names, incorrect formats, active SVG, and undeclared origins', async t => {
  const {authorize, downloadsDirectory, upload} = await openFixture(t);
  const token = await authorize();
  for (const name of ['../outside.svg', 'folder\\outside.svg', 'CON.svg', 'name.svg.psd', 'ending .svg', 'image.exe', 'image.svg:stream']) {
    assert.equal((await upload(token, randomUUID(), 'svg', name, svg)).status, 400, name);
  }
  assert.equal((await upload(token, randomUUID(), 'psd', 'wrong.psd', svg)).status, 400);
  assert.equal((await upload(token, randomUUID(), 'psd', 'short.psd', psd.subarray(0, 40))).status, 400);
  assert.equal((await upload(token, randomUUID(), 'svg', 'wrong.svg', psd)).status, 400);
  const active = Buffer.from(svg.toString().replace('</svg>', '<script>var example=1</script></svg>'));
  assert.equal((await upload(token, randomUUID(), 'svg', 'script.svg', active)).status, 400);
  const external = Buffer.from(svg.toString().replace('data:image/png;base64,iVBORw0KGgo=', 'https://example.test/a.png'));
  assert.equal((await upload(token, randomUUID(), 'svg', 'external.svg', external)).status, 400);
  const handler = Buffer.from(svg.toString().replace('viewBox=', 'onload="confirm(1)" viewBox='));
  assert.equal((await upload(token, randomUUID(), 'svg', 'handler.svg', handler)).status, 400);
  assert.equal((await upload(token, randomUUID(), 'svg', 'wrong.svg', svg, {Origin: undefined})).status, 403);
  assert.equal((await upload(token, randomUUID(), 'svg', 'wrong.svg', svg, {'Content-Type': 'text/html'})).status, 415);
  assert.deepEqual(await fs.readdir(downloadsDirectory), []);
});

test('an authorized staging request can retrieve a receipt after losing its response body', async t => {
  const {authorize, bridge, downloadsDirectory, file, headers} = await openFixture(t);
  const token = await authorize(), id = randomUUID();
  const outgoing = http.request(bridge.origin + '/local-export/file/' + id, {
    method: 'POST', headers: {...headers('psd', 'receipt.psd'), 'Content-Length': psd.length, Authorization: 'Bearer ' + token},
  });
  await new Promise((resolve, reject) => {
    outgoing.once('error', reject);
    outgoing.once('response', incoming => { incoming.destroy(); resolve(); });
    outgoing.end(psd);
  });
  assert.deepEqual(await (await file(id, {token})).json(),
    {id, format: 'psd', requestedName: 'receipt.psd', filename: 'receipt.psd', bytes: psd.length, sha256: sha256(psd)});
  assert.deepEqual(await fs.readdir(downloadsDirectory), ['receipt.psd']);
});

test('oversize and expired session uploads are rejected and shutdown drains an incomplete transfer', async t => {
  const {authorize, bridge, downloadsDirectory, file, headers, issue, session} = await openFixture(t);
  const now = Date.now();
  const ticket = await issue();
  const clock = t.mock.method(Date, 'now', () => now + 3 * 60_000);
  assert.equal((await session(ticket)).status, 401);
  const token = await authorize();
  const oversized = http.request(bridge.origin + '/local-export/file/' + randomUUID(), {
    method: 'POST',
    headers: {...headers('psd', 'large.psd'), 'Content-Length': 512 * 1024 * 1024 + 1, Authorization: 'Bearer ' + token},
  });
  await new Promise((resolve, reject) => {
    oversized.once('error', reject);
    oversized.once('response', incoming => {
      incoming.resume();
      assert.equal(incoming.statusCode, 413);
      oversized.destroy();
      resolve();
    });
    oversized.flushHeaders();
  });
  clock.mock.mockImplementation(() => now + 9 * 60 * 60_000);
  assert.equal((await file(randomUUID(), {token})).status, 401);
  const activeToken = await authorize(), active = randomUUID();
  const incoming = http.request(bridge.origin + '/local-export/file/' + active, {
    method: 'POST',
    headers: {...headers('psd', 'shutdown.psd'), 'Content-Length': psd.length, Authorization: 'Bearer ' + activeToken},
  });
  const lost = new Promise(resolve => incoming.once('error', resolve));
  incoming.write(psd.subarray(0, 64));
  await waitFor(async () => {
    const names = await fs.readdir(downloadsDirectory);
    assert.equal(names.length, 1);
    assert.ok(names[0].endsWith('.part'));
  });
  await bridge.close();
  await lost;
  assert.deepEqual(await fs.readdir(downloadsDirectory), []);
});

test('disconnect retires staged bytes and explicit cancellation prevents late or repeated publication', async t => {
  const {authorize, bridge, downloadsDirectory, file, headers, upload} = await openFixture(t);
  const token = await authorize(), id = randomUUID(), route = '/local-export/file/' + id;
  const outgoing = http.request(bridge.origin + route, {
    method: 'POST', headers: {...headers('svg', 'cancel.svg'), 'Content-Length': svg.length, Authorization: 'Bearer ' + token},
  });
  const disconnected = new Promise(resolve => outgoing.on('error', resolve));
  outgoing.write(svg.subarray(0, 128));
  await waitFor(async () => {
    const response = await file(id, {token});
    assert.equal((await response.json()).error.code, 'EXPORT_PENDING');
  });
  outgoing.destroy();
  await disconnected;
  await waitFor(async () => {
    const response = await file(id, {token});
    assert.equal((await response.json()).error.code, 'EXPORT_CANCELLED');
    assert.deepEqual(await fs.readdir(downloadsDirectory), []);
  });
  const early = randomUUID();
  const cancelled = await file(early, {method: 'DELETE', token, headers: {Origin: bridge.origin}});
  assert.equal((await cancelled.json()).error.code, 'EXPORT_CANCELLED');
  assert.equal((await (await upload(token, early, 'svg', 'cancel.svg', svg)).json()).error.code, 'EXPORT_CANCELLED');
  assert.deepEqual(await fs.readdir(downloadsDirectory), []);
});
