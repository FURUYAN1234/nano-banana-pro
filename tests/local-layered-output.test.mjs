import test from 'node:test';
import assert from 'node:assert/strict';
import {promises as fs} from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {writePsdBuffer} from 'ag-psd';
import {createLocalLayeredOutput} from '../src/lib/local-layered-output.js';
import {startBridge} from '../mcp/src/bridge.mjs';

const ticket = 'a'.repeat(43);
const token = 'b'.repeat(43);
const svg = {filename: '漫画.svg', file: new Blob(['<svg/>'], {type: 'image/svg+xml;charset=utf-8'})};
const psd = {filename: '漫画.psd', file: new Blob(['8BPS'], {type: 'image/vnd.adobe.photoshop'})};
const requestId = '17f5a9e5-434d-4eee-bc0b-377db2bcd588';
const secondId = 'f518f17d-274e-4c36-b397-b80050e45fea';
const receipt = (item = svg, id = requestId) => ({
  id, format: item.filename.split('.').at(-1), requestedName: item.filename, filename: item.filename,
  bytes: item.file.size, sha256: 'b1'.repeat(32),
});
const response = (value, status = 200) => Response.json(value, {status});
const protocolFailure = (code, status) => response({error: {code}}, status);

function launch(run, {origin = 'http://127.0.0.1:4321', pathname = '/nano-banana-pro/', hash, ids = [requestId]} = {}) {
  const calls = [];
  const browser = {
    location: {origin, pathname, search: '?view=edit', hash: hash ?? '#mcp=abc&exportTicket=' + ticket},
    history: {state: {view: 'edit'}, replaceState: (...parameters) => calls.push({parameters})},
    crypto: {randomUUID: () => {
      assert.ok(ids.length, 'Unexpected extra save ID');
      return ids.shift();
    }},
    fetch: async (path, options) => {
      calls.push({path, options});
      return run(path, options, calls);
    },
  };
  const output = createLocalLayeredOutput(browser);
  return {output, calls};
}

test('only the exact loopback route with a ticket starts a same-origin exchange', () => {
  for (const options of [
    {origin: 'https://furuyan1234.github.io'}, {origin: 'http://localhost:4321'},
    {origin: 'http://127.0.0.2:4321'}, {pathname: '/'}, {hash: '#mcp=abc'},
  ]) {
    const {output, calls} = launch(() => assert.fail('unexpected exchange'), options);
    assert.equal(output, null);
    assert.deepEqual(calls, []);
  }
  const {output, calls} = launch(() => assert.fail('unexpected exchange'), {hash: '#exportTicket=bad&mcp=abc'});
  assert.equal(output, null);
  assert.deepEqual(calls, [{parameters: [{view: 'edit'}, '', '/nano-banana-pro/?view=edit#mcp=abc']}]);
});

test('consumes only the ticket before starting a session and waits for it before sending the requested Blob', async () => {
  const session = Promise.withResolvers();
  const phases = [];
  const {output, calls} = launch(path => path.endsWith('/session') ? session.promise
    : response({...receipt(psd), filename: '漫画 (2).psd'}));
  const saving = output.save('psd', 1, psd, new AbortController().signal, phase => phases.push(phase));
  assert.deepEqual(calls[0], {parameters: [{view: 'edit'}, '', '/nano-banana-pro/?view=edit#mcp=abc']});
  assert.equal(calls.length, 2);
  assert.equal(calls[1].path, '/local-export/session');
  assert.equal(calls[1].options.method, 'POST');
  assert.equal(calls[1].options.headers.Authorization, 'Bearer ' + ticket);
  assert.equal(calls[1].options.redirect, 'error');
  assert.equal(calls[1].options.referrerPolicy, 'no-referrer');
  assert.equal(calls[1].options.credentials, 'omit');
  session.resolve(response({token}));
  assert.equal((await saving).filename, '漫画 (2).psd');
  assert.deepEqual(calls.slice(2).map(call => call.path), ['/local-export/file/' + requestId]);
  assert.deepEqual(calls[2].options.headers, {
    Authorization: 'Bearer ' + token, 'Content-Type': 'image/vnd.adobe.photoshop',
    'x-export-format': 'psd', 'x-export-name': encodeURIComponent(psd.filename),
  });
  assert.equal(calls[2].options.body, psd.file);
  assert.equal(output.pending('psd', 1), undefined);
  assert.deepEqual(phases, ['保存先を確認中', 'ダウンロードフォルダーに保存中']);
});

test('a CLIP runtime probe timeout asks the user to retry the save', async () => {
  const {output, calls} = launch(path => path.endsWith('/session') ? response({token})
    : protocolFailure('CLIP_RUNTIME_TIMEOUT', 503));
  await assert.rejects(output.ensureClipReady(new AbortController().signal), /しばらくしてから保存/);
  assert.deepEqual(calls.slice(2).map(({path, options}) => [path, options.method]), [['/local-export/clip', 'GET']]);
});

test('a refused session allows the browser path and never uploads the artwork', async () => {
  const {output, calls} = launch(() => response({}, 401));
  assert.equal(await output.save('svg', 1, svg, new AbortController().signal), null);
  assert.equal(calls.length, 2);
});

test('emergency stop during session exchange does not start or cancel an upload that never existed', async () => {
  const session = Promise.withResolvers();
  const {output, calls} = launch(() => session.promise);
  const controller = new AbortController();
  const saving = output.save('svg', 1, svg, controller.signal);
  controller.abort();
  await assert.rejects(saving, {name: 'AbortError'});
  session.resolve(response({token}));
  assert.equal(calls.length, 2);
});

test('a lost acknowledgement probes and retries the same ID when it is absent', async () => {
  let uploaded = false;
  let posts = 0;
  const {output, calls} = launch((path, options) => {
    if (path.endsWith('/session')) return response({token});
    if (options.method === 'GET') return uploaded ? response(receipt()) : protocolFailure('EXPORT_NOT_FOUND', 404);
    if (++posts === 1) throw new TypeError('Connection interrupted');
    uploaded = true;
    return response(receipt());
  });
  await assert.rejects(output.save('svg', 1, svg, new AbortController().signal), {code: 'LOCAL_EXPORT_UNCONFIRMED'});
  assert.equal(output.pending('svg', 1), svg);
  await output.save('svg', 1, svg, new AbortController().signal);
  assert.deepEqual(calls.slice(2).map(call => call.options.method), ['POST', 'GET', 'GET', 'POST']);
  assert.ok(calls.slice(2).every(call => call.path.endsWith(requestId)));
  assert.equal(output.pending('svg', 1), undefined);
});

test('a malformed acknowledgement stays unresolved until a matching receipt arrives, without writing again', async () => {
  const {output, calls} = launch((path, options) => {
    if (path.endsWith('/session')) return response({token});
    return options.method === 'POST' ? response({...receipt(), bytes: 999}) : response(receipt());
  });
  await assert.rejects(output.save('svg', 1, svg, new AbortController().signal), {code: 'LOCAL_EXPORT_UNCONFIRMED'});
  assert.equal((await output.save('svg', 1, svg, new AbortController().signal)).sha256, receipt().sha256);
  assert.deepEqual(calls.slice(2).map(call => call.options.method), ['POST', 'GET']);
  assert.ok(calls.slice(2).every(call => call.path.endsWith(requestId)));
});

test('an authenticated write failure keeps the converted file and waits for an explicit retry with a new ID', async () => {
  const {output, calls} = launch((path, options) => {
    if (path.endsWith('/session')) return response({token});
    assert.equal(options.headers.Authorization, 'Bearer ' + token);
    if (path.endsWith(requestId)) return protocolFailure('EXPORT_WRITE_FAILED', 500);
    assert.equal(options.body, svg.file);
    return response(receipt(svg, secondId));
  }, {ids: [requestId, secondId]});
  await assert.rejects(output.save('svg', 1, svg, new AbortController().signal), {
    code: 'LOCAL_EXPORT_FAILED', message: /空き容量.*再試行.*追加のAPI料金はかかりません/,
  });
  assert.equal(output.pending('svg', 1), undefined);
  assert.equal(output.retained('svg', 1), svg);
  assert.deepEqual(calls.slice(2).map(call => [call.options.method, call.path.split('/').at(-1)]), [
    ['POST', requestId], ['GET', requestId],
  ]);
  assert.equal((await output.save('svg', 1, null, new AbortController().signal)).id, secondId);
  assert.equal(output.retained('svg', 1), undefined);
});

test('the real local bridge confirms a write failure and stores one file on the next explicit click', async t => {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'manga-save-protocol-'));
  const filename = '保存再試行.psd';
  const destination = path.join(directory, filename);
  const serviceToken = 'manual-save-test-service';
  let diskUnavailable = true;
  const bridge = await startBridge({
    store: {async rejectLinkedFile(file) {
      assert.equal(file, directory);
      if (diskUnavailable) throw Object.assign(new Error('write failed'), {code: 'ENOSPC'});
    }},
    jobs: {downloadsDirectory: directory}, appRoot: '.', distDirectory: '.', port: 0,
    mcpHttp: {token: serviceToken},
  });
  t.after(async () => {
    await bridge.close();
    await fs.rm(destination, {force: true});
    await fs.rmdir(directory);
  });
  const serviceResponse = await fetch(bridge.origin + '/service/manual-page', {
    method: 'POST', headers: {Authorization: 'Bearer ' + serviceToken},
  });
  assert.equal(serviceResponse.status, 200);
  const requests = [];
  const location = new URL((await serviceResponse.json()).url);
  const ids = [requestId, secondId];
  const output = createLocalLayeredOutput({
    location, history: {replaceState() {}},
    crypto: {randomUUID: () => ids.shift()},
    fetch: async (url, options) => {
      const actual = await fetch(bridge.origin + url, {...options, headers: {...options.headers, Origin: bridge.origin}});
      requests.push([options.method, url.split('/').at(-1), actual.status, actual.ok ? null : (await actual.clone().json()).error.code]);
      return actual;
    },
  });
  const imageData = {width: 1, height: 1, data: new Uint8ClampedArray([0, 0, 0, 255])};
  const bytes = writePsdBuffer({width: 1, height: 1, imageData, children: [{name: 'Image', imageData}]});
  const file = new Blob([bytes], {type: 'image/vnd.adobe.photoshop'});
  await assert.rejects(output.save('psd', 1, {filename, file}, new AbortController().signal), {code: 'LOCAL_EXPORT_FAILED'});
  assert.deepEqual(await fs.readdir(directory), []);
  assert.deepEqual(requests.slice(1), [
    ['POST', requestId, 500, 'EXPORT_WRITE_FAILED'],
    ['GET', requestId, 500, 'EXPORT_WRITE_FAILED'],
  ]);
  diskUnavailable = false;
  assert.equal((await output.save('psd', 1, null, new AbortController().signal)).id, secondId);
  assert.deepEqual(requests.slice(3), [['POST', secondId, 200, null]]);
  assert.deepEqual(await fs.readdir(directory), [filename]);
  assert.deepEqual(await fs.readFile(destination), bytes);
});

test('a reported write failure stays unresolved until its authenticated GET confirms it', async () => {
  let statusAttempts = 0;
  const {output, calls} = launch((path, options) => {
    if (path.endsWith('/session')) return response({token});
    if (options.method === 'POST' || ++statusAttempts === 2) return protocolFailure('EXPORT_WRITE_FAILED', 500);
    return protocolFailure('EXPORT_UNAVAILABLE', 500);
  });
  await assert.rejects(output.save('svg', 1, svg, new AbortController().signal), {code: 'LOCAL_EXPORT_UNCONFIRMED'});
  assert.equal(output.pending('svg', 1), svg);
  await assert.rejects(output.save('svg', 1, svg, new AbortController().signal), {code: 'LOCAL_EXPORT_FAILED'});
  assert.deepEqual(calls.slice(2).map(call => call.options.method), ['POST', 'GET', 'GET']);
  assert.ok(calls.slice(2).every(call => call.path.endsWith(requestId)));
});

test('an expired session keeps the unresolved operation and asks to check Downloads without another upload', async () => {
  const {output, calls} = launch((path, options) => {
    if (path.endsWith('/session')) return response({token});
    if (options.method === 'POST') throw new TypeError('Connection interrupted after sending');
    return protocolFailure('EXPORT_SESSION_REQUIRED', 401);
  });
  for (let attempt = 0; attempt < 2; attempt++) {
    await assert.rejects(output.save('svg', 1, svg, new AbortController().signal), {
      code: 'LOCAL_EXPORT_UNCONFIRMED', message: /ダウンロードフォルダー.*ファイル.*起動し直/,
    });
    assert.equal(output.pending('svg', 1), svg);
  }
  assert.deepEqual(calls.slice(2).map(call => call.options.method), ['POST', 'GET', 'GET']);
  assert.ok(calls.slice(2).every(call => call.path.endsWith(requestId)));
});

test('an unrecognized 404 does not authorize resending the file', async () => {
  const {output, calls} = launch((path, options) => {
    if (path.endsWith('/session')) return response({token});
    if (options.method === 'POST') throw new TypeError('Connection interrupted');
    return response({}, 404);
  });
  for (let attempt = 0; attempt < 2; attempt++) {
    await assert.rejects(output.save('svg', 1, svg, new AbortController().signal), {code: 'LOCAL_EXPORT_UNCONFIRMED'});
  }
  assert.deepEqual(calls.slice(2).map(call => call.options.method), ['POST', 'GET', 'GET']);
});

for (const alreadyCommitted of [false, true]) {
  test('emergency stop uses a separate cancellation request ' + (alreadyCommitted ? 'after commit' : 'before commit'), async () => {
    const uploadStarted = Promise.withResolvers();
    const {output, calls} = launch((path, options) => {
      if (path.endsWith('/session')) return response({token});
      if (options.method === 'DELETE') {
        assert.equal(options.signal.aborted, false);
        return alreadyCommitted ? response(receipt()) : protocolFailure('EXPORT_CANCELLED', 409);
      }
      if (path.endsWith(secondId)) return response(receipt(svg, secondId));
      uploadStarted.resolve();
      return new Promise((_, reject) => options.signal.addEventListener('abort', () => reject(options.signal.reason), {once: true}));
    }, {ids: [requestId, secondId]});
    const controller = new AbortController();
    const saving = output.save('svg', 1, svg, controller.signal);
    await uploadStarted.promise;
    controller.abort();
    if (alreadyCommitted) assert.equal((await saving).id, requestId);
    else await assert.rejects(saving, {name: 'AbortError'});
    assert.equal(output.pending('svg', 1), undefined);
    assert.deepEqual(calls.slice(2).map(call => [call.options.method, call.path.split('/').at(-1)]), [
      ['POST', requestId], ['DELETE', requestId],
    ]);
    assert.equal((await output.save('svg', 1, svg, new AbortController().signal)).id, secondId);
  });
}
