import {createHash, randomBytes, randomUUID} from 'node:crypto';
import {linkSync, lstatSync, promises as fs, copyFileSync, constants, openSync, fsyncSync, closeSync, fstatSync, readSync, unlinkSync} from 'node:fs';
import path from 'node:path';
import {createClipConverter, verifyClip} from './clip-converter.mjs';
import {printService} from './print-export.mjs';
import {decode as decodePng} from 'fast-png';
import {resolveDownloadsDirectory} from './exports.mjs';
import {extractGeneratedImageMetadata} from '../../src/lib/generated-image-metadata.js';

const minute = 60_000;
const maxBytes = 512 * 1024 * 1024;
const maxPngBytes = 64 * 1024 * 1024;
const pngEndChunk = Buffer.from('0000000049454e44ae426082', 'hex');
const maxCollisionNumber = 1_000;
const collisionSuffix = number => ` (${number})`;
const maxNameBytes = 255 - Buffer.byteLength(collisionSuffix(maxCollisionNumber));
const mediaTypes = {svg: 'image/svg+xml', psd: 'image/vnd.adobe.photoshop', png: 'image/png', clip: 'application/octet-stream'};
const secret = () => randomBytes(32).toString('base64url');
const idPattern = /^[a-f\d]{8}-[a-f\d]{4}-4[a-f\d]{3}-[89ab][a-f\d]{3}-[a-f\d]{12}$/;
const problem = (status, code) => Object.assign(new Error(code), {status, code});
const invalid = () => problem(400, 'EXPORT_FORMAT_INVALID');
const cancelled = () => problem(409, 'EXPORT_CANCELLED');
const tooLarge = () => problem(413, 'EXPORT_TOO_LARGE');
const typeOf = req => String(req.headers['content-type'] ?? '').split(';', 1)[0].trim().toLowerCase();
const bearer = req => /^Bearer ([\w-]{43})$/.exec(req.headers.authorization ?? '')?.[1];

function exportName(req, format) {
  let name;
  try { name = decodeURIComponent(req.headers['x-export-name'] ?? ''); }
  catch { throw problem(400, 'EXPORT_NAME_INVALID'); }
  const stem = name.slice(0, -format.length - 1);
  if (!name.endsWith('.' + format) || !stem || Buffer.byteLength(name) > maxNameBytes ||
      /[<>:"/\\|?*\x00-\x1f\x7f\u202a-\u202e\u2066-\u2069]/u.test(name) ||
      /^[. ]|[. ]$/.test(stem) ||
      /^(?:CON|PRN|AUX|NUL|CONIN\$|CONOUT\$|COM[1-9¹²³]|LPT[1-9¹²³]) *(?:\.|$)/i.test(stem))
    throw problem(400, 'EXPORT_NAME_INVALID');
  return name;
}

async function confirmPng(file, size, embedProduction) {
  const chunks = [];
  for await (const chunk of file.createReadStream({start: 0, autoClose: false})) chunks.push(chunk);
  const png = Buffer.concat(chunks);
  if (png.length !== size || !png.subarray(-pngEndChunk.length).equals(pngEndChunk)) throw invalid();
  try {
    const record = await extractGeneratedImageMetadata('data:image/png;base64,' + png.toString('base64'));
    if (Boolean(record) !== embedProduction) throw invalid();
    if (!embedProduction) {
      const width = png.readUInt32BE(16), height = png.readUInt32BE(20);
      if (!(width && height && width * height <= 32_000_000)) throw invalid();
      decodePng(png, {checkCrc: true});
    }
  } catch { throw invalid(); }
}

async function confirmPsd(file, size) {
  const header = Buffer.alloc(26);
  async function read(buffer, at) {
    if ((await file.read(buffer, 0, buffer.length, at)).bytesRead !== buffer.length) throw invalid();
  }
  await read(header, 0);
  const channels = header.readUInt16BE(12), height = header.readUInt32BE(14), width = header.readUInt32BE(18);
  if (header.toString('ascii', 0, 4) !== '8BPS' || header.readUInt16BE(4) !== 1 ||
      !header.subarray(6, 12).every(value => !value) || ![3, 4].includes(channels) ||
      !width || !height || width > 30_000 || height > 30_000 || width * height > 32_000_000 ||
      header.readUInt16BE(22) !== 8 || header.readUInt16BE(24) !== 3) throw invalid();
  const length = Buffer.alloc(4);
  let offset = header.length;
  // Skip the color-mode, image resources and layer/mask sections. A layered
  // output must end with the original-size, raw or RLE composite.
  for (let section = 0; section < 3; section++) {
    await read(length, offset);
    const bytes = length.readUInt32BE();
    if ((section === 2 && bytes < 8) || offset + 4 + bytes + 2 > size) throw invalid();
    offset += 4 + bytes;
  }
  const compression = Buffer.alloc(2);
  await read(compression, offset);
  offset += 2;
  if (compression.readUInt16BE() === 0) {
    if (offset + width * height * channels !== size) throw invalid();
  } else if (compression.readUInt16BE() === 1) {
    const rows = Buffer.alloc(height * channels * 2);
    await read(rows, offset);
    offset += rows.length;
    for (let at = 0; at < rows.length; at += 2) offset += rows.readUInt16BE(at);
    if (offset !== size) throw invalid();
  } else throw invalid();
}

const svgNamespace = 'http://www.w3.org/2000/svg';
const namespaces = {
  xmlns: svgNamespace,
  'xmlns:xlink': 'http://www.w3.org/1999/xlink',
  'xmlns:inkscape': 'http://www.inkscape.org/namespaces/inkscape',
  'xmlns:x': 'adobe:ns:meta/',
  'xmlns:rdf': 'http://www.w3.org/1999/02/22-rdf-syntax-ns#',
  'xmlns:furu': 'https://furuyan1234.github.io/nano-banana-pro/metadata/1.0/',
};
const svgTags = new Set([
  'svg', 'metadata', 'x:xmpmeta', 'rdf:RDF', 'rdf:Description', 'furu:productionRecord',
  'defs', 'g', 'image', 'path', 'rect', 'clipPath', 'mask', 'linearGradient', 'stop', 'text', 'tspan',
  'inkscape:path-effect',
]);
const svgAttrs = new Set([
  'id', 'width', 'height', 'viewBox', 'x', 'y', 'x1', 'x2', 'y1', 'y2', 'd', 'transform', 'fill-rule',
  'stroke-width', 'stroke-linejoin', 'stroke-linecap', 'opacity', 'fill-opacity', 'stroke-opacity',
  'maskUnits', 'maskContentUnits', 'gradientUnits', 'offset', 'stop-opacity', 'xml:space', 'font-family',
  'font-weight', 'font-size', 'writing-mode', 'text-anchor', 'dominant-baseline', 'inkscape:groupmode',
  'inkscape:label', 'inkscape:original-d', 'effect', 'is_visible', 'lpeversion', 'offset_points',
  'sort_points', 'interpolator_type', 'interpolator_beta', 'start_linecap_type', 'end_linecap_type',
  'linejoin_type', 'miter_limit', 'rdf:about',
]);
const plainStyles = new Set(['display:none', 'writing-mode:vertical-rl;text-orientation:mixed']);
const paints = new Set(['fill', 'stroke', 'stop-color', 'clip-path', 'mask']);

function safeSvgAttribute(tag, name, value) {
  if(name==='data-ink-center')return tag==='path'&&/^[MLACQZ0-9eE.,+ \-]+$/.test(value);
  if(name==='data-ink-widths')return tag==='path'&&/^[0-9eE.,+ \-]+$/.test(value);
  if (Object.hasOwn(namespaces, name)) return value === namespaces[name];
  if (name === 'style') return plainStyles.has(value);
  if (paints.has(name)) return /^[a-z]+$|^#[0-9a-f]{3,8}$|^url\(#[\w-]+\)$/i.test(value);
  if (name === 'inkscape:path-effect') return /^#[\w-]+$/.test(value);
  if (name === 'xlink:href') return tag === 'image' && /^data:image\/png;base64,iVBORw0KGgo[A-Za-z0-9+/]*={0,2}$/.test(value);
  return svgAttrs.has(name) && (name !== 'effect' || value === 'powerstroke') &&
    (name !== 'rdf:about' || value === '');
}

// Only inspect the SVG writer's passive vocabulary. Never construct or execute
// an XML document, resolve entities, fetch links or parse its embedded raster.
function svgInspector(embedProduction) {
  const decoder = new TextDecoder('utf-8', {fatal: true});
  const stack = [], layers = new Set(['art-raster', 'art-vector', 'balloons']);
  let pending = [], pendingSize = 0, started = false, ended = false, record = false, raster = false;
  function inspect(piece) {
    const end = piece.indexOf('>');
    if (end < 0) throw invalid();
    const contents = piece.slice(end + 1);
    const markup = piece.slice(0, end);
    if (markup.startsWith('/')) {
      if (stack.pop() !== markup.slice(1)) throw invalid();
      if (!stack.length) ended = true;
    } else {
      const match = /^([:\w-]+)(?=[\t\n\r /]|$)/.exec(markup);
      if (!match || ended || !svgTags.has(match[1])) throw invalid();
      const tag = match[1];
      const attrs = new Map();
      const attribute = /[\t\n\r ]+([:\w-]+)="([^"<]*)"/y;
      let last = match[0].length;
      attribute.lastIndex = last;
      let next;
      while ((next = attribute.exec(markup))) {
        const [,name,value] = next;
        if (attrs.has(name) || !safeSvgAttribute(tag, name, value)) throw invalid();
        attrs.set(name, value);
        last = attribute.lastIndex;
      }
      const terminal = markup.slice(last);
      if (!/^[\t\n\r ]*\/?$/.test(terminal)) throw invalid();
      const selfClosing = terminal.endsWith('/');
      const parent = stack.at(-1);
      if (!parent) {
        const width = Number(attrs.get('width')), height = Number(attrs.get('height'));
        if (tag !== 'svg' || selfClosing || attrs.get('xmlns') !== svgNamespace || !Number.isSafeInteger(width) ||
            !Number.isSafeInteger(height) || width < 1 || height < 1 || width * height > 32_000_000 ||
            attrs.get('viewBox') !== `0 0 ${width} ${height}`) throw invalid();
      } else if (tag === 'svg') throw invalid();
      if (tag === 'g' && parent === 'svg' && attrs.get('inkscape:groupmode') === 'layer') layers.delete(attrs.get('id'));
      if (tag === 'image' && attrs.has('xlink:href')) raster = true;
      if (tag === 'furu:productionRecord' && parent === 'rdf:Description' && stack[1] === 'metadata' &&
          contents.trimStart().startsWith('{')) record = true;
      if (!selfClosing) {
        if (stack.length >= 64) throw invalid();
        stack.push(tag);
      }
    }
    if (contents.includes('\x00') || (stack.length === 0 && contents.trim())) throw invalid();
  }
  function append(part) {
    pendingSize += part.length;
    // A single image tag can carry a base64 original-resolution PNG.
    if (pendingSize > 192 * 1024 * 1024) throw invalid();
    if (part) pending.push(part);
  }
  function scan(text) {
    let offset = 0;
    for (let split = text.indexOf('<'); split !== -1; split = text.indexOf('<', offset)) {
      append(text.slice(offset, split));
      const piece = pending.join('');
      pending = [];
      pendingSize = 0;
      if (started) inspect(piece);
      else if (piece.trim()) throw invalid();
      started = true;
      offset = split + 1;
    }
    append(text.slice(offset));
  }
  return {
    update(bytes) {
      try { scan(decoder.decode(bytes, {stream: true})); }
      catch { throw invalid(); }
    },
    finish() {
      try { scan(decoder.decode()); inspect(pending.join('')); }
      catch { throw invalid(); }
      if (!started || !ended || stack.length || layers.size || record !== embedProduction || !raster) throw invalid();
    },
  };
}

// Network shares such as WSL's Windows file provider cannot publish a hard
// link. Keep exclusive creation and verify the copied bytes before receipt.
function publishExport(temp, destination, digest) {
  try { linkSync(temp, destination); return; }
  catch (error) { if (!['ENOTSUP', 'EOPNOTSUPP', 'ENOSYS'].includes(error.code)) throw error; }
  copyFileSync(temp, destination, constants.COPYFILE_EXCL);
  let handle, identity;
  try {
    handle = openSync(destination, 'r+');
    identity = fstatSync(handle);
    if (!sameFile(lstatSync(destination), identity)) throw problem(503, 'EXPORT_DESTINATION_UNAVAILABLE');
    fsyncSync(handle);
    const hash = createHash('sha256'), buffer = Buffer.allocUnsafe(1024 * 1024);
    let count;
    while ((count = readSync(handle, buffer)) !== 0) hash.update(buffer.subarray(0, count));
    if (hash.digest('hex') !== digest || !sameFile(lstatSync(destination), identity))
      throw problem(500, 'EXPORT_READBACK_FAILED');
  } catch (error) {
    if (handle !== undefined) { closeSync(handle); handle = undefined; }
    if (identity && sameFile(lstatSync(destination), identity)) unlinkSync(destination);
    throw error;
  } finally { if (handle !== undefined) closeSync(handle); }
}

export function createManualLayeredExports(store, jobs) {
  const convertClip = createClipConverter();
  const tickets = new Map(), sessions = new Map(), running = new Set();
  let stopped = false;
  function retire() {
    const now = Date.now();
    for (const [ticket, expires] of tickets) if (expires <= now) tickets.delete(ticket);
    for (const [token, session] of sessions) if (session.expires <= now) {
      session.abort.abort();
      sessions.delete(token);
    }
  }
  const timer = setInterval(retire, minute);
  timer.unref();

  function issue(origin) {
    if (stopped) throw problem(503, 'EXPORT_UNAVAILABLE');
    retire();
    if (tickets.size >= 64) throw problem(429, 'EXPORT_TICKETS_BUSY');
    const ticket = secret();
    tickets.set(ticket, Date.now() + 2 * minute);
    return {url: origin + '/nano-banana-pro/#exportTicket=' + ticket};
  }

  function checkActive(req, res, session, operation) {
    if (stopped || session.expires <= Date.now() || operation.cancelled ||
        session.abort.signal.aborted || req.socket.destroyed || res.destroyed) throw cancelled();
  }

  async function write(req, res, session, operation, format, name, declared) {
    let handle, temp, stagedInfo;
    const byteLimit = format === 'png' ? maxPngBytes : maxBytes;
    const check = () => checkActive(req, res, session, operation);
    const abortUpload = () => { operation.cancelled = true; req.destroy(); };
    const interrupted = () => { operation.cancelled = true; };
    session.abort.signal.addEventListener('abort', abortUpload, {once: true});
    operation.abort = abortUpload;
    req.once('aborted', interrupted);
    res.once('close', interrupted);
    try {
      const requested = jobs.downloadsDirectory || await resolveDownloadsDirectory();
      if (!path.isAbsolute(requested)) throw problem(503, 'EXPORT_DESTINATION_UNAVAILABLE');
      await store.rejectLinkedFile(requested);
      const downloads = await fs.realpath(requested);
      const directoryInfo = await fs.stat(downloads);
      if (!directoryInfo.isDirectory()) throw problem(503, 'EXPORT_DESTINATION_UNAVAILABLE');
      check();
      const staged = path.join(downloads, `.manga-layered-${randomUUID()}.part`);
      handle = await fs.open(staged, 'wx+', 0o600);
      temp = staged;
      stagedInfo = await handle.stat();
      const hash = createHash('sha256');
      let bytes = 0;
      const svg = format === 'svg' ? svgInspector(operation.embedProduction) : null;
      for await (const chunk of req.iterator({destroyOnReturn: false})) {
        check();
        bytes += chunk.length;
        if (bytes > byteLimit) throw tooLarge();
        svg?.update(chunk);
        hash.update(chunk);
        for (let at = 0; at < chunk.length;) {
          const {bytesWritten} = await handle.write(chunk, at, chunk.length - at);
          if (!bytesWritten) throw problem(500, 'EXPORT_WRITE_FAILED');
          at += bytesWritten;
        }
      }
      check();
      if (!req.complete || !bytes || (declared !== null && bytes !== declared)) throw invalid();
      if (svg) svg.finish();
      else if (format === 'png') await confirmPng(handle, bytes, operation.embedProduction);
      else if (format === 'clip') await verifyClip(handle, bytes);
      else await confirmPsd(handle, bytes);
      await handle.sync();
      if ((await handle.stat()).size !== bytes) throw problem(500, 'EXPORT_READBACK_FAILED');
      const readback = createHash('sha256');
      for await (const chunk of handle.createReadStream({start: 0, autoClose: false})) {
        check();
        readback.update(chunk);
      }
      const sha256 = readback.digest('hex');
      if (sha256 !== hash.digest('hex')) throw problem(500, 'EXPORT_READBACK_FAILED');
      await handle.close();
      handle = undefined;
      const nameInfo = lstatSync(temp);
      const currentDir = lstatSync(downloads);
      if (!sameFile(nameInfo, stagedInfo) || !sameFile(currentDir, directoryInfo))
        throw problem(503, 'EXPORT_DESTINATION_UNAVAILABLE');
      for (let suffix = 1; suffix <= maxCollisionNumber; suffix++) {
        const filename = suffix === 1 ? name : name.slice(0, -format.length - 1) + collisionSuffix(suffix) + '.' + format;
        check();
        try {
          // The check and atomic exclusive publish cannot be interleaved
          // by stop, session expiry, another request, or socket close.
          publishExport(temp, path.join(downloads, filename), sha256);
          operation.receipt = {id: operation.id, format, requestedName: name, filename, bytes, sha256};
          return operation.receipt;
        } catch (error) {
          if (error.code !== 'EEXIST') throw error;
        }
      }
      throw problem(409, 'EXPORT_NAME_IN_USE');
    } catch (error) {
      operation.failure = operation.cancelled || stopped || req.aborted || res.destroyed
        ? cancelled() : error.status ? error : problem(500, 'EXPORT_WRITE_FAILED');
      throw operation.failure;
    } finally {
      operation.abort = undefined;
      req.off('aborted', interrupted);
      res.off('close', interrupted);
      session.abort.signal.removeEventListener('abort', abortUpload);
      try { await handle?.close(); }
      finally {
        if (temp) {
          try {
            if (sameFile(lstatSync(temp), stagedInfo)) await fs.unlink(temp);
          } catch (error) { if (error.code !== 'ENOENT') throw error; }
        }
      }
    }
  }

  function status(existing) {
    if (!existing) throw problem(404, 'EXPORT_NOT_FOUND');
    if (existing.receipt) return existing.receipt;
    if (existing.cancelled) throw cancelled();
    throw existing.failure ?? problem(409, 'EXPORT_PENDING');
  }

  async function handle(req, res, url, origin) {
    retire();
    if (stopped) throw problem(503, 'EXPORT_UNAVAILABLE');
    if (url.origin !== origin || (req.method !== 'GET' && req.headers.origin !== origin))
      throw problem(403, 'ORIGIN_REJECTED');
    const token = bearer(req);
    if (req.method === 'POST' && url.pathname === '/local-export/session') {
      if (!tickets.has(token)) throw problem(401, 'EXPORT_TICKET_REQUIRED');
      if (typeOf(req) !== 'application/json') throw problem(415, 'EXPORT_CONTENT_TYPE_INVALID');
      let body = '';
      for await (const chunk of req.iterator({destroyOnReturn: false})) {
        body += chunk.toString('utf8');
        if (body.length > 64) throw problem(400, 'EXPORT_SESSION_REQUEST_INVALID');
      }
      if (!/^\s*\{\s*\}\s*$/.test(body)) throw problem(400, 'EXPORT_SESSION_REQUEST_INVALID');
      if (stopped || req.socket.destroyed || res.destroyed) throw cancelled();
      if ((tickets.get(token) ?? 0) <= Date.now()) throw problem(401, 'EXPORT_TICKET_REQUIRED');
      if (sessions.size >= 32) throw problem(429, 'EXPORT_SESSIONS_BUSY');
      tickets.delete(token);
      const sessionToken = secret();
      sessions.set(sessionToken, {expires: Date.now() + 8 * 60 * minute, operations: new Map(), abort: new AbortController()});
      return {token: sessionToken};
    }
    if (url.pathname.startsWith('/local-export/print/')) {
      const session = sessions.get(token);
      if (!session) throw problem(401, 'EXPORT_SESSION_REQUIRED');
      return printService(store,jobs).manual(req,session,url.pathname.slice('/local-export/print/'.length));
    }
    if (url.pathname === '/local-export/clip') {
      const session = sessions.get(token);
      if (!session) throw problem(401, 'EXPORT_SESSION_REQUIRED');
      return await convertClip(req, res, session);
    }
    const id = url.pathname.slice('/local-export/file/'.length);
    if (!url.pathname.startsWith('/local-export/file/') || !idPattern.test(id))
      throw problem(404, 'EXPORT_NOT_FOUND');
    const session = sessions.get(token);
    if (!session) throw problem(401, 'EXPORT_SESSION_REQUIRED');
    const existing = session.operations.get(id);
    if (req.method === 'GET') return status(existing);
    if (!['POST', 'DELETE'].includes(req.method)) throw problem(405, 'METHOD_NOT_ALLOWED');
    if (!existing && session.operations.size >= 256) throw problem(429, 'EXPORT_OPERATIONS_BUSY');
    if (req.method === 'DELETE') {
      if (existing?.receipt) return existing.receipt;
      if (existing) {
        existing.cancelled = true;
        existing.abort?.();
      } else session.operations.set(id, {cancelled: true});
      throw cancelled();
    }
    const format = req.headers['x-export-format'];
    if (!Object.hasOwn(mediaTypes, format) || typeOf(req) !== mediaTypes[format] ||
        req.headers['content-encoding'] !== undefined)
      throw problem(415, 'EXPORT_CONTENT_TYPE_INVALID');
    const name = exportName(req, format);
    const production = req.headers['x-export-production'];
    if (production !== undefined && production !== 'none') throw invalid();
    const embedProduction = production !== 'none';
    const declared = req.headers['content-length'] === undefined ? null : Number(req.headers['content-length']);
    const byteLimit = format === 'png' ? maxPngBytes : maxBytes;
    if (declared !== null && declared > byteLimit) throw tooLarge();
    if (!declared && declared !== null) throw invalid();
    if (existing) {
      if (existing.format && (existing.format !== format || existing.name !== name || existing.embedProduction !== embedProduction ||
          (existing.receipt && declared !== null && existing.receipt.bytes !== declared)))
        throw problem(409, 'EXPORT_ID_CONFLICT');
      return status(existing);
    }
    if (running.size) throw problem(409, 'EXPORT_BUSY');
    const operation = {id, format, name, embedProduction, cancelled: false};
    session.operations.set(id, operation);
    const transfer = write(req, res, session, operation, format, name, declared);
    running.add(transfer);
    try { return await transfer; }
    finally { running.delete(transfer); }
  }

  return {
    issue,
    handle,
    stop() {
      stopped = true;
      clearInterval(timer);
      tickets.clear();
      for (const session of sessions.values()) session.abort.abort();
      sessions.clear();
      return Promise.allSettled(running);
    },
  };
}

const sameFile = (a, b) => b && a.dev === b.dev && a.ino === b.ino && !a.isSymbolicLink();
