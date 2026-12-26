import {execFile} from 'node:child_process';
import {constants} from 'node:fs';
import {access, lstat, mkdtemp, readdir, readFile, rm, writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {delimiter, isAbsolute, join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {promisify} from 'node:util';

const script = fileURLToPath(new URL('../clip/export_page.py', import.meta.url));
const run = promisify(execFile);
const problem = (status, code) => Object.assign(new Error(code), {status, code});
const maxPayload = 64 * 1024 * 1024;
const argument = (python, args, options) =>
  run(python, ['-I', '-B', script, ...args], {windowsHide: true, maxBuffer: 65_536, ...options});

export async function verifyClip(file, length) {
  const header = Buffer.alloc(64);
  if (length < 112 || (await file.read(header, 0, header.length, 0)).bytesRead !== header.length ||
      header.toString('ascii', 0, 8) !== 'CSFCHUNK' || header.readBigUInt64BE(8) !== BigInt(length) ||
      header.readBigUInt64BE(16) !== 24n || header.toString('ascii', 24, 32) !== 'CHNKHead' ||
      header.readBigUInt64BE(32) !== 40n) throw problem(400, 'EXPORT_FORMAT_INVALID');
  const offset = header.readBigUInt64BE(48);
  if (offset < 80n || offset > BigInt(length - 48)) throw problem(400, 'EXPORT_FORMAT_INVALID');
  const sql = Buffer.alloc(32);
  const foot = Buffer.alloc(16);
  if ((await file.read(sql, 0, sql.length, Number(offset))).bytesRead !== sql.length ||
      (await file.read(foot, 0, foot.length, length - foot.length)).bytesRead !== foot.length ||
      sql.toString('ascii', 0, 8) !== 'CHNKSQLi' || sql.toString('ascii', 16, 32) !== 'SQLite format 3\x00' ||
      offset + sql.readBigUInt64BE(8) + 32n !== BigInt(length) ||
      foot.toString('ascii', 0, 8) !== 'CHNKFoot' || foot.readBigUInt64BE(8) !== 0n)
    throw problem(400, 'EXPORT_FORMAT_INVALID');
}

async function clipPythonCandidates(local) {
  const nazori = join(local, 'NazoriKun');
  const nazoriRuntimes = await readdir(nazori, {withFileTypes: true}).catch(() => []);
  const installed = (process.env.PATH || '').split(delimiter)
    .map(directory => directory.trim().replace(/^"(.*)"$/, '$1'))
    .filter(directory => isAbsolute(directory) && !/[\\/]WindowsApps(?:[\\/]|$)/i.test(directory))
    .map(directory => join(directory, 'python.exe'));
  return new Set([
    join(local, 'SuperFURU-Manga', 'clip-runtime-v2', 'tools', 'python.exe'),
    ...nazoriRuntimes.filter(entry => entry.isDirectory() && /^clip-runtime-3[.]13[.]\d+-\d+$/.test(entry.name))
      .sort((a, b) => b.name.localeCompare(a.name, 'en', {numeric: true}))
      .map(entry => join(nazori, entry.name, 'python.exe')),
    ...['SuperFURU-Manga', 'NazoriKun'].map(app => join(local, app, 'clip-runtime-v1', 'Scripts', 'python.exe')),
    ...installed,
  ]);
}

export function createClipRuntime() {
  let verified;
  async function runtime(signal) {
    const local = process.env.LOCALAPPDATA;
    if (process.platform !== 'win32' || !local || !isAbsolute(local)) return null;
    if (verified && await access(verified, constants.F_OK).then(() => true, () => false)) return verified;
    let probeTimedOut = false;
    for (const python of await clipPythonCandidates(local)) {
      try {
        signal.throwIfAborted();
        if (!(await lstat(python)).isFile()) continue;
        const {stdout} = await argument(python, ['--probe'], {signal, timeout: 120_000});
        if (stdout.trim() === 'ready') return (verified = python);
      } catch (error) {
        signal.throwIfAborted();
        probeTimedOut ||= error.killed === true;
      }
    }
    if (probeTimedOut) throw problem(503, 'CLIP_RUNTIME_TIMEOUT');
    return null;
  }

  return runtime;
}

export function createClipConverter() {
  let active = false;
  const runtime = createClipRuntime();
  return async (req, res, session) => {
    if (!['GET', 'POST'].includes(req.method)) throw problem(405, 'METHOD_NOT_ALLOWED');
    const controller = new AbortController();
    const cancel = () => controller.abort();
    const signal = AbortSignal.any([session.abort.signal, controller.signal]);
    res.once('close', cancel);
    let folder;
    let ownsWorker = false;
    try {
      if (req.method === 'POST') {
        if (req.headers['content-type'] !== 'application/vnd.furu.clip-layers' ||
            req.headers['content-encoding'] !== undefined) throw problem(415, 'EXPORT_CONTENT_TYPE_INVALID');
        const length = Number(req.headers['content-length']);
        if (!Number.isSafeInteger(length) || length <= 4 || length > maxPayload)
          throw problem(413, 'EXPORT_TOO_LARGE');
        if (active) throw problem(409, 'CLIP_BUSY');
        active = ownsWorker = true;
      }
      const python = await runtime(signal);
      if (!python) throw problem(503, 'CLIP_SETUP_REQUIRED');
      if (req.method === 'GET') return {ready: true};
      const chunks = [];
      let received = 0;
      for await (const chunk of req.iterator({destroyOnReturn: false})) {
        signal.throwIfAborted();
        received += chunk.length;
        if (received > maxPayload) throw problem(413, 'EXPORT_TOO_LARGE');
        chunks.push(chunk);
      }
      if (!req.complete || received !== Number(req.headers['content-length']))
        throw problem(400, 'EXPORT_FORMAT_INVALID');
      folder = await mkdtemp(join(tmpdir(), 'manga-clip-'));
      const input = join(folder, 'layers.bin'), output = join(folder, 'page.clip');
      await writeFile(input, Buffer.concat(chunks), {flag: 'wx', signal});
      await argument(python, [input, output], {signal, timeout: 240_000});
      const bytes = await readFile(output, {signal});
      res.writeHead(200, {'Content-Type': 'application/octet-stream', 'Content-Length': bytes.length,
        'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff'});
      res.end(bytes);
    } catch (error) {
      if (signal.aborted) throw problem(409, 'EXPORT_CANCELLED');
      if (error.status) throw error;
      if (error.stderr?.trim() === 'ink-too-complex') throw problem(422, 'CLIP_INK_TOO_COMPLEX');
      if (error.stderr?.trim() === 'invalid-image') throw problem(400, 'EXPORT_FORMAT_INVALID');
      throw problem(500, 'CLIP_CONVERSION_FAILED');
    } finally {
      res.removeListener('close', cancel);
      if (folder) await rm(folder, {recursive: true, force: true}).catch(() => {});
      if (ownsWorker) active = false;
    }
  };
}
